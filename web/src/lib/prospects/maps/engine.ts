// Moteur des listes « Prospects - Maps » : une cascade de sources, chacune indépendante des autres.
//
// 1. Recherche OpenStreetMap (catégories × zones de la liste). Gratuit.
//    Si OpenStreetMap ne répond pas pour une zone : avertissement + bascule automatique sur Google Places pour cette zone.
// 2. Enrichissement des établissements sans téléphone (ou sans e-mail) :
//      a) site web de l'établissement (gratuit) ;
//      b) s'il manque toujours le téléphone : Google Places (dans le quota gratuit).
// 3. Zone épuisée (plus rien à enrichir) : découverte Google des établissements absents d'OpenStreetMap.
//
// Quotas :
// - OpenStreetMap : requêtes Overpass une à une avec une pause, géocodage Nominatim à 1 requête / seconde ;
// - Google Places : plafond mensuel GOOGLE_MONTHLY_LIMIT, partagé par tout l'espace (enrichissement + découverte) ;
// - autres connecteurs : plafond de leur offre gratuite (CONNECTORS[].monthly), étalé sur les jours restants du mois.
//   Quand le quota est atteint, la recherche s'arrête où elle en est et reprend le mois suivant (état dans maps_lists.discovery_state).
// Une source en panne est signalée (cloche de notifications) et n'arrête jamais les autres.

import "server-only";
import { supabaseAdmin } from "../../supabase/server";
import { notifyWorkspace } from "../../notify";
import { MAPS_CATEGORIES, categoryFromOsmTags } from "./categories";
import { overpass, osmFields, resolveCityArea, normalizePhone } from "./osm";
import { findContactOnWebsite } from "./website";
import { findPlace, discoverPlaces, type GooglePlace } from "./google";
import {
  CONNECTORS,
  DEFAULT_ORDER,
  DISCOVERY_LABEL,
  dailyAllowance,
  isQuotaMessage,
  isDiscoveryProvider,
  brightdataCollect,
  brightdataTrigger,
  crawlbruleeHtml,
  gmapsExtractorPage,
  octoparseCollect,
  octoparseTrigger,
  serpapiPage,
  OCTOPARSE_MAX_ROWS,
  type ConnectorId,
  type DiscoveryProvider,
  type Search,
} from "./connectors";
import { MAPS_COUNTRIES } from "./zones";
import { zoneCodes, zoneLabel, zoneSelector, ZONES, type MapsCountry } from "./zones";

type SB = ReturnType<typeof supabaseAdmin>;

export interface MapsList {
  id: string;
  workspace_id: string;
  name: string;
  country: MapsCountry;
  regions: string[];
  cities: string[];
  categories: string[];
  enrich_website: boolean;
  enrich_google: boolean;
  google_discovery: boolean;
  phone_only?: boolean; // ne garder que les établissements avec téléphone
  last_run_at?: string | null;
  last_discovery_at?: string | null;
  priority?: number;
  completed_at?: string | null;
  active?: boolean;
  source_order?: string[] | null;
  discovery_state?: DiscoveryState | null;
}

/** Avancement de la découverte d'une liste, conservé d'une exécution (et d'un mois) à l'autre. */
interface DiscoveryState {
  run?: string; // last_run_at de la recherche OpenStreetMap concernée
  done?: Record<string, string>; // « zone|catégorie » → connecteur qui l'a traitée
  jobs?: Record<string, { p: DiscoveryProvider; id: string; at: string; reserved: number }>; // collectes asynchrones en cours
  osm?: string; // run pour lequel OpenStreetMap a complété (quand il est placé après des connecteurs)
}

const MAX_PER_RUN = 5000; // garde-fou par exécution de liste
/**
 * Requêtes Google Places par mois et par espace. Les champs demandés (téléphone, site) relèvent de la tranche
 * « Text Search Enterprise », gratuite jusqu'à 1 000 requêtes par mois : on s'arrête avant, avec une marge.
 */
export const GOOGLE_MONTHLY_LIMIT = 900;
const OVERPASS_PAUSE_MS = 1500; // entre deux requêtes Overpass (usage raisonnable des serveurs publics)
const WEBSITE_CONCURRENCY = 6;

const isQuotaError = (e: unknown) => isQuotaMessage(errMsg(e));
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const month = () => new Date().toISOString().slice(0, 7);

async function getIntegration(db: SB, workspaceId: string, provider: string) {
  const { data } = await db.from("integrations").select("access_token, config").eq("workspace_id", workspaceId).eq("provider", provider).maybeSingle();
  return data as { access_token: string | null; config: Record<string, unknown> | null } | null;
}

/** Enregistre l'état d'une source (dernière erreur, dernier succès) sans toucher au reste de sa configuration. */
async function setSourceHealth(db: SB, workspaceId: string, provider: string, error: string | null) {
  const row = await getIntegration(db, workspaceId, provider);
  const config = { ...(row?.config ?? {}), last_error: error, ...(error ? { last_error_at: new Date().toISOString() } : { last_ok_at: new Date().toISOString() }) };
  if (row) await db.from("integrations").update({ config }).eq("workspace_id", workspaceId).eq("provider", provider);
  else if (provider === "osm") await db.from("integrations").insert({ workspace_id: workspaceId, provider: "osm", account_label: "OpenStreetMap", config });
}

// ───────────── Quota Google Places ─────────────

/** Compteur mensuel de requêtes Google Places d'un espace, avec arrêt propre si Google refuse. */
export class GoogleBudget {
  private used: number;
  private failed = false;
  private constructor(
    private db: SB,
    private workspaceId: string,
    readonly key: string | null,
    private config: Record<string, unknown>,
  ) {
    const u = config.usage as { month?: string; calls?: number } | undefined;
    this.used = u?.month === month() ? (u.calls ?? 0) : 0;
  }

  static async load(db: SB, workspaceId: string) {
    const row = await getIntegration(db, workspaceId, "google_places");
    return new GoogleBudget(db, workspaceId, row?.access_token ?? null, row?.config ?? {});
  }

  get connected() {
    return !!this.key;
  }
  get remaining() {
    return Math.max(0, GOOGLE_MONTHLY_LIMIT - this.used);
  }
  /** Google utilisable maintenant (connecté, pas en panne, quota restant). */
  get available() {
    return this.connected && !this.failed && this.remaining > 0;
  }
  /** Réserve une requête ; false si Google n'est pas utilisable. */
  take = () => {
    if (!this.available) return false;
    this.used++;
    return true;
  };
  /** Google signale son quota épuisé : compteur au maximum jusqu'à la fin du mois (le connecteur suivant prend le relais). */
  async exhaust() {
    this.used = GOOGLE_MONTHLY_LIMIT;
  }
  /** Google a refusé : on arrête de l'appeler pour cette exécution et on prévient. */
  async fail(e: unknown) {
    if (this.failed) return;
    this.failed = true;
    const msg = errMsg(e);
    await setSourceHealth(this.db, this.workspaceId, "google_places", msg);
    await notifyWorkspace(this.workspaceId, `Prospects - Maps : Google Places ne répond plus (${msg}). La recherche continue avec OpenStreetMap et les sites web. Vérifiez la clé dans Réglages › Intégrations.`).catch(() => undefined);
  }
  async save() {
    if (!this.connected) return;
    const row = await getIntegration(this.db, this.workspaceId, "google_places");
    const config: Record<string, unknown> = { ...(row?.config ?? {}), usage: { month: month(), calls: this.used } };
    if (!this.failed && this.used > 0) {
      config.last_error = null;
      config.last_ok_at = new Date().toISOString();
    }
    await this.db.from("integrations").update({ config }).eq("workspace_id", this.workspaceId).eq("provider", "google_places");
  }
  /** Prévient une fois quand le quota du mois est épuisé. */
  async warnIfExhausted() {
    if (this.connected && !this.failed && this.remaining === 0)
      await notifyWorkspace(this.workspaceId, `Prospects - Maps : quota gratuit Google Places du mois atteint (${GOOGLE_MONTHLY_LIMIT} requêtes). Google reprendra le 1er du mois prochain ; OpenStreetMap et les sites web continuent.`).catch(() => undefined);
  }
}

// ───────────── Quota des connecteurs (offres gratuites) ─────────────

const day = () => new Date().toISOString().slice(0, 10);
function daysLeftInMonth() {
  const d = new Date();
  const last = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth() + 1, 0)).getUTCDate();
  return last - d.getUTCDate() + 1;
}

/**
 * Compteur mensuel d'un connecteur, étalé sur le mois : chaque jour, au plus (reste du mois ÷ jours restants).
 * Ce qui n'est pas utilisé un jour reste disponible les jours suivants ; le compteur repart à zéro le 1er.
 */
export class ConnectorBudget {
  private used: number;
  private today: number;
  private failed = false;
  private constructor(
    private db: SB,
    private workspaceId: string,
    readonly id: ConnectorId,
    readonly key: string | null,
    private config: Record<string, unknown>,
  ) {
    const u = config.usage as { month?: string; calls?: number; day?: string; dayCalls?: number } | undefined;
    this.used = u?.month === month() ? (u.calls ?? 0) : 0;
    this.today = u?.day === day() ? (u.dayCalls ?? 0) : 0;
  }
  static async load(db: SB, workspaceId: string, id: ConnectorId) {
    const row = await getIntegration(db, workspaceId, id);
    return new ConnectorBudget(db, workspaceId, id, row?.access_token ?? null, row?.config ?? {});
  }
  get monthly() {
    return CONNECTORS[this.id].monthly;
  }
  get connected() {
    return !!this.key;
  }
  get remainingMonth() {
    return Math.max(0, this.monthly - this.used);
  }
  /** Reste autorisé aujourd'hui (étalement sur les jours restants du mois). */
  get remainingToday() {
    return dailyAllowance(this.monthly, this.used, this.today, daysLeftInMonth());
  }
  get available() {
    return this.connected && !this.failed && this.remainingToday > 0;
  }
  /** Réserve jusqu'à `n` unités ; renvoie ce qui est accordé (0 si indisponible). */
  take = (n = 1) => {
    if (!this.available) return 0;
    const granted = Math.min(n, this.remainingToday);
    this.used += granted;
    this.today += granted;
    return granted;
  };
  /** Ajuste après coup (coût réel différent de la réservation ; négatif = remboursement). */
  adjust(n: number) {
    this.used = Math.max(0, this.used + n);
    this.today = Math.max(0, this.today + n);
  }
  /** Le service signale son quota épuisé : compteur au maximum jusqu'à la fin du mois (alerte envoyée par save()). */
  async exhaust() {
    this.today += Math.max(0, this.monthly - this.used);
    this.used = this.monthly;
  }
  async fail(e: unknown) {
    if (this.failed) return;
    this.failed = true;
    const msg = errMsg(e);
    await setSourceHealth(this.db, this.workspaceId, this.id, msg);
    await notifyWorkspace(this.workspaceId, `Prospects - Maps : ${CONNECTORS[this.id].label} ne répond plus (${msg}). Les autres sources continuent. Vérifiez la clé dans Réglages › Intégrations.`).catch(() => undefined);
  }
  async save() {
    if (!this.connected) return;
    const row = await getIntegration(this.db, this.workspaceId, this.id);
    const prev = (row?.config ?? {}) as Record<string, unknown>;
    const config: Record<string, unknown> = { ...prev, usage: { month: month(), calls: this.used, day: day(), dayCalls: this.today } };
    if (!this.failed && this.used > 0) {
      config.last_error = null;
      config.last_ok_at = new Date().toISOString();
    }
    // Une seule alerte par mois quand l'offre gratuite est épuisée
    if (this.remainingMonth === 0 && prev.exhausted_month !== month()) {
      config.exhausted_month = month();
      await notifyWorkspace(this.workspaceId, `Prospects - Maps : offre gratuite ${CONNECTORS[this.id].label} du mois épuisée (${this.monthly} ${CONNECTORS[this.id].unit}). Les recherches en cours reprendront le 1er du mois prochain.`).catch(() => undefined);
    }
    await this.db.from("integrations").update({ config }).eq("workspace_id", this.workspaceId).eq("provider", this.id);
  }
}

/** Sources d'une liste : son propre ordre si elle en a un, sinon celui de son pays, sinon tout dans l'ordre par défaut. */
async function listSources(db: SB, list: Pick<MapsList, "workspace_id" | "country" | "source_order">): Promise<string[]> {
  if (list.source_order) return list.source_order;
  const { data } = await db.from("maps_settings").select("source_order").eq("workspace_id", list.workspace_id).maybeSingle();
  return ((data?.source_order ?? {}) as Record<string, string[]>)[list.country] ?? ["osm", ...DEFAULT_ORDER];
}

/**
 * Plan de recherche d'une liste, selon la place d'OpenStreetMap dans ses sources :
 * - `before` : connecteurs (branchés) placés au-dessus d'OpenStreetMap → cherchent d'abord ;
 * - OpenStreetMap (sans quota) cherche ensuite toute la zone ;
 * - `after` : connecteurs placés en dessous → complètent.
 * OpenStreetMap « en tête » (aucun connecteur branché au-dessus) : il cherche dès le lancement de la liste.
 */
export async function sourcePlan(db: SB, list: Pick<MapsList, "workspace_id" | "country" | "source_order">, connected?: (p: DiscoveryProvider) => boolean) {
  const sources = await listSources(db, list);
  const i = sources.indexOf("osm");
  const providers = sources.filter(isDiscoveryProvider);
  const osm = i >= 0;
  const before = osm ? sources.slice(0, i).filter(isDiscoveryProvider).filter((p) => !connected || connected(p)) : [];
  const after = osm ? sources.slice(i + 1).filter(isDiscoveryProvider) : providers;
  return { osm, osmFirst: osm && before.length === 0, before, after, providers };
}

// ───────────── 1. Recherche OpenStreetMap (et bascule Google) ─────────────

function buildOverpassQuery(areaSelector: string, categories: string[]) {
  const parts = categories.flatMap((k) => (MAPS_CATEGORIES[k]?.osm ?? []).map((f) => `nwr${f}["name"](area.z);`));
  return `[out:json][timeout:180][maxsize:536870912];${areaSelector}->.z;(${parts.join("")});out center tags;`;
}

interface Found {
  osm_id?: string | null;
  google_place_id?: string | null;
  name: string;
  category: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  postcode: string | null;
  city: string | null;
  region: string | null;
  lat: number | null;
  lon: number | null;
  details: Record<string, string>;
  phone_source: string | null;
  email_source: string | null;
}

/** Libellés de recherche Google d'une liste : ses communes, sinon ses zones (et les départements d'une région française). */
function placeLabels(list: MapsList): { label: string; region: string | null }[] {
  if (list.cities.length) return list.cities.map((c) => ({ label: c, region: list.regions[0] ?? null }));
  const out: { label: string; region: string | null }[] = [];
  for (const code of list.regions) {
    const zone = ZONES[list.country].find((z) => z.code === code);
    if (zone?.children?.length) out.push(...zone.children.map((c) => ({ label: c.label, region: c.code })));
    else out.push({ label: zoneLabel(code), region: code });
  }
  return out;
}

type AnyPlace = GooglePlace & { email?: string | null };
/** Source affichée « via … » : Google Places → "google", autres connecteurs → leur identifiant. */
const sourceOf = (p: DiscoveryProvider) => (p === "google_places" ? "google" : p);

const fromPlace = (p: AnyPlace, category: string, region: string | null, provider: DiscoveryProvider = "google_places"): Found => ({
  google_place_id: p.place_id,
  osm_id: null,
  name: p.name,
  category,
  phone: p.phone,
  email: p.email ?? null,
  website: p.website,
  address: p.address,
  postcode: p.postcode,
  city: p.city,
  region,
  lat: p.lat,
  lon: p.lon,
  details: provider === "google_places" ? {} : { source: DISCOVERY_LABEL[provider] },
  phone_source: p.phone ? sourceOf(provider) : null,
  email_source: p.email ? sourceOf(provider) : null,
});
const fromGoogle = (p: GooglePlace, category: string, region: string | null) => fromPlace(p, category, region);

/** Exécute une liste : OpenStreetMap, bascule Google si besoin, enregistrement sans doublons. */
/**
 * Recherche OpenStreetMap d'une liste. `complement` : OpenStreetMap passe après des connecteurs (sa place dans les
 * sources) : les établissements déjà trouvés sont complétés au lieu d'être dupliqués, et la date de recherche ne bouge pas.
 */
export async function runMapsList(list: MapsList, db: SB = supabaseAdmin(), opts: { complement?: boolean } = {}) {
  const osmRow = await getIntegration(db, list.workspace_id, "osm");
  const endpoint = (osmRow?.config?.endpoint as string | null | undefined) ?? null;
  const google = await GoogleBudget.load(db, list.workspace_id);
  const categories = list.categories.filter((k) => k in MAPS_CATEGORIES);
  if (!categories.length) throw new Error("Choisissez au moins une catégorie");

  const found = new Map<string, Found>();
  const osmErrors: string[] = [];
  const fallback: { label: string; region: string | null }[] = [];

  // Zones : communes si renseignées (plus précis), sinon provinces / régions de la liste blanche.
  // OpenStreetMap décoché, ou placé après des connecteurs branchés : pas de recherche OpenStreetMap maintenant
  // (les connecteurs prennent la main ; OpenStreetMap complétera à son tour, via discoverExhaustedLists).
  const src = opts.complement ? null : await loadDiscoverySources(db, list.workspace_id);
  const useOsm = opts.complement || (await sourcePlan(db, list, src?.connected)).osmFirst;
  const zones: { selector: string | null; region: string | null; label: string }[] = [];
  if (!useOsm) {
    // rien : la découverte par connecteurs démarre dès cette recherche enregistrée
  } else if (list.cities.length) {
    for (const city of list.cities) {
      try {
        const a = await resolveCityArea(city, list.country);
        zones.push({ selector: `area(id:${a.areaId})`, region: list.regions[0] ?? null, label: city });
      } catch (e) {
        osmErrors.push(errMsg(e));
        fallback.push({ label: city, region: list.regions[0] ?? null });
      }
    }
  } else {
    const allowed = zoneCodes(list.country);
    for (const code of list.regions.filter((r) => allowed.has(r)))
      zones.push({ selector: zoneSelector(list.country, code), region: code, label: zoneLabel(code) });
  }
  if (useOsm && !zones.length && !fallback.length) throw new Error("Choisissez au moins une province/région ou une commune");

  for (const [i, zone] of zones.entries()) {
    if (found.size >= MAX_PER_RUN) break;
    if (i) await sleep(OVERPASS_PAUSE_MS);
    try {
      const elements = await overpass(buildOverpassQuery(zone.selector!, categories), endpoint);
      for (const e of elements) {
        if (found.size >= MAX_PER_RUN) break;
        const f = osmFields(e);
        if (!f.name || found.has(f.osm_id)) continue;
        found.set(f.osm_id, {
          ...f,
          name: f.name,
          category: categoryFromOsmTags(e.tags ?? {}, categories),
          region: zone.region,
          phone_source: f.phone ? "osm" : null,
          email_source: f.email ? "osm" : null,
        });
      }
    } catch (e) {
      osmErrors.push(errMsg(e));
      fallback.push({ label: zone.label, region: zone.region });
    }
  }

  // OpenStreetMap en panne pour une ou plusieurs zones : avertissement + bascule Google Places sur ces zones
  let googleFallback = 0;
  if (osmErrors.length && opts.complement) {
    await setSourceHealth(db, list.workspace_id, "osm", osmErrors[0]); // en complément : les connecteurs suivants prendront le relais
  } else if (osmErrors.length) {
    const what = `OpenStreetMap ne répond pas (${[...new Set(osmErrors)].join(" · ")})`;
    await setSourceHealth(db, list.workspace_id, "osm", osmErrors[0]);
    if (google.available) {
      for (const z of fallback)
        for (const key of categories) {
          const c = MAPS_CATEGORIES[key];
          const places = await discoverPlaces(google.key!, { query: `${c.googleQuery ?? c.label} ${z.label}`, includedType: c.google, regionCode: list.country }, google.take).catch(async (e) => {
            await google.fail(e);
            return [];
          });
          for (const p of places) if (!found.has(`g:${p.place_id}`) && (!list.phone_only || p.phone)) found.set(`g:${p.place_id}`, fromGoogle(p, key, z.region));
          googleFallback += places.length;
        }
    }
    await notifyWorkspace(
      list.workspace_id,
      `Prospects - Maps « ${list.name} » : ${what}. ${google.connected ? (googleFallback ? `Bascule automatique sur Google Places : ${googleFallback} établissements trouvés.` : "Google Places n'a pas pu prendre le relais (quota atteint ou clé refusée).") : "Connectez Google Places dans Réglages › Intégrations pour qu'il prenne le relais."}`,
    ).catch(() => undefined);
  } else if (zones.length) {
    await setSourceHealth(db, list.workspace_id, "osm", null);
  }

  if (opts.complement && found.size) {
    // Établissement déjà trouvé par un connecteur (même nom, à moins de 200 m) : on complète au lieu d'ajouter
    const known: { id: string; name: string; lat: number | null; lon: number | null; phone: string | null; email: string | null; website: string | null }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from("maps_prospects").select("id,name,lat,lon,phone,email,website").eq("workspace_id", list.workspace_id).contains("list_ids", [list.id]).is("osm_id", null).range(from, from + 999);
      known.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const byName = new Map<string, typeof known>();
    for (const k of known) byName.set(norm(k.name), [...(byName.get(norm(k.name)) ?? []), k]);
    for (const [id, f] of found) {
      const twin = byName.get(norm(f.name))?.find((k) => near(k, f));
      if (!twin) continue;
      const patch: Record<string, unknown> = { osm_id: f.osm_id };
      if (!twin.phone && f.phone) Object.assign(patch, { phone: f.phone, phone_source: "osm" });
      if (!twin.email && f.email) Object.assign(patch, { email: f.email, email_source: "osm" });
      if (!twin.website && f.website) patch.website = f.website;
      await db.from("maps_prospects").update(patch).eq("id", twin.id);
      found.delete(id);
    }
  }

  const { created, total } = await saveFound(db, list, [...found.values()]);
  await google.save();
  await google.warnIfExhausted();
  if (opts.complement) return { total, created };

  const notes = [
    found.size >= MAX_PER_RUN && `Limite de ${MAX_PER_RUN} établissements atteinte : affinez par département ou commune.`,
    osmErrors.length && `OpenStreetMap indisponible pour ${fallback.length} zone${fallback.length > 1 ? "s" : ""}${googleFallback ? ` (relais Google : ${googleFallback} établissements)` : ""}.`,
  ].filter(Boolean);
  await db
    .from("maps_lists")
    .update({ last_run_at: new Date().toISOString(), last_run_new: created, last_run_total: total, last_error: notes.join(" ") || null })
    .eq("id", list.id);
  return { total, created };
}

/** Enregistre les établissements trouvés : nouveaux insérés, existants rattachés à la liste. */
async function saveFound(db: SB, list: MapsList, items: Found[]) {
  let created = 0;
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500);
    const osmIds = chunk.map((x) => x.osm_id).filter(Boolean) as string[];
    const gIds = chunk.map((x) => x.google_place_id).filter(Boolean) as string[];
    const existing: { id: string; osm_id: string | null; google_place_id: string | null }[] = [];
    if (osmIds.length) {
      const { data } = await db.from("maps_prospects").select("id, osm_id, google_place_id").eq("workspace_id", list.workspace_id).in("osm_id", osmIds);
      existing.push(...(data ?? []));
    }
    if (gIds.length) {
      const { data } = await db.from("maps_prospects").select("id, osm_id, google_place_id").eq("workspace_id", list.workspace_id).in("google_place_id", gIds);
      existing.push(...(data ?? []));
    }
    const known = new Set(existing.flatMap((e) => [e.osm_id, e.google_place_id].filter(Boolean)));
    if (existing.length) await db.rpc("maps_add_list", { p_ids: existing.map((e) => e.id), p_list: list.id });

    const fresh = chunk
      .filter((x) => !known.has(x.osm_id ?? "") && !known.has(x.google_place_id ?? ""))
      .map((x) => ({
        workspace_id: list.workspace_id,
        list_ids: [list.id],
        name: x.name,
        category: x.category,
        phone: x.phone,
        email: x.email,
        website: x.website,
        address: x.address,
        postcode: x.postcode,
        city: x.city,
        region: x.region,
        country: list.country,
        lat: x.lat,
        lon: x.lon,
        osm_id: x.osm_id ?? null,
        google_place_id: x.google_place_id ?? null,
        phone_source: x.phone_source,
        email_source: x.email_source,
        enrich_status: x.phone && x.email ? "done" : "pending",
        details: x.details,
      }));
    if (fresh.length) {
      const { error } = await db.from("maps_prospects").insert(fresh);
      if (error) throw new Error(error.message);
      created += fresh.length;
    }
  }
  return { created, total: items.length };
}

// ───────────── 2. Enrichissement : site web, puis Google Places ─────────────

type PendingRow = { id: string; name: string; city: string | null; lat: number | null; lon: number | null; website: string | null; phone: string | null; email: string | null; list_ids: string[]; google_place_id: string | null; enriched_at: string | null };

/**
 * Complète les établissements sans téléphone ou sans e-mail, jusqu'à `deadline` (ms epoch).
 * Cascade : site web (gratuit), puis Google Places seulement si le téléphone manque encore.
 * Un établissement qui attend Google alors que le quota est atteint reste « en attente » pour le mois suivant.
 */
export async function enrichPending(workspaceId: string, opts: { deadline: number; batch?: number; listId?: string }, db: SB = supabaseAdmin()) {
  const google = await GoogleBudget.load(db, workspaceId);
  // Crawl Brulee : lit les sites qui bloquent la lecture directe, dans son quota gratuit
  const crawl = await ConnectorBudget.load(db, workspaceId, "crawlbrulee");
  const viaCrawl = async (url: string) => {
    if (!crawl.take(1)) return null;
    try {
      const r = await crawlbruleeHtml(crawl.key!, url);
      crawl.adjust(r.credits - 1);
      return r.html;
    } catch (e) {
      crawl.adjust(-1); // les échecs ne sont pas facturés
      if (/\b(401|402|403|429)\b/.test(errMsg(e))) await crawl.fail(e);
      return null;
    }
  };
  const fallback = crawl.connected ? viaCrawl : undefined;
  const { data: lists } = await db.from("maps_lists").select("id, enrich_website, enrich_google").eq("workspace_id", workspaceId);
  const listOpts = new Map<string, { w: boolean; g: boolean }>((lists ?? []).map((l: { id: string; enrich_website: boolean; enrich_google: boolean }) => [l.id, { w: l.enrich_website, g: l.enrich_google }]));
  const runStart = new Date().toISOString();
  let done = 0;

  const enrichOne = async (r: PendingRow) => {
    const useWebsite = r.list_ids.some((id) => listOpts.get(id)?.w ?? true);
    // Déjà connu de Google (trouvé ou déjà interrogé) : inutile de repayer une requête
    const wantsGoogle = r.list_ids.some((id) => listOpts.get(id)?.g ?? true) && google.connected && !r.google_place_id;
    const patch: Record<string, unknown> = {};
    let website = r.website;
    const phone = () => r.phone ?? (patch.phone as string | undefined);
    const email = () => r.email ?? (patch.email as string | undefined);

    // a) Site web de l'établissement (gratuit) — une seule fois : un établissement déjà passé qui attend Google ne le relit pas
    if (useWebsite && website && !r.enriched_at) {
      const c = await findContactOnWebsite(website, fallback);
      if (!phone() && c.phone) Object.assign(patch, { phone: normalizePhone(c.phone) ?? c.phone, phone_source: "website" });
      if (!email() && c.email) Object.assign(patch, { email: c.email, email_source: "website" });
    }

    // b) Google Places, seulement si le téléphone manque toujours
    let waitingForGoogle = false;
    if (!phone() && wantsGoogle) {
      if (google.take()) {
        const p = await findPlace(google.key!, { name: r.name, city: r.city, lat: r.lat, lon: r.lon }).catch(async (e) => {
          await google.fail(e);
          return null;
        });
        if (p) {
          patch.google_place_id = r.google_place_id ?? p.place_id;
          if (p.phone) Object.assign(patch, { phone: p.phone, phone_source: "google" });
          if (!website && p.website) {
            website = p.website;
            patch.website = p.website;
            // Site découvert via Google : on y cherche l'e-mail (gratuit)
            if (useWebsite && !email()) {
              const c = await findContactOnWebsite(website, fallback);
              if (c.email) Object.assign(patch, { email: c.email, email_source: "website" });
            }
          }
        }
      } else {
        waitingForGoogle = true; // quota du mois atteint ou Google en panne : on réessaiera plus tard
      }
    }

    const complete = !!phone();
    await db
      .from("maps_prospects")
      .update({
        ...patch,
        // « en attente » = Google n'a pas encore pu être essayé ; enriched_at évite de le reprendre dans la même exécution
        enrich_status: complete && email() ? "done" : waitingForGoogle ? "pending" : complete ? "done" : useWebsite || wantsGoogle ? "failed" : "skipped",
        enriched_at: new Date().toISOString(),
      })
      .eq("id", r.id);
    done++;
  };

  let lastBatch = "";
  while (Date.now() < opts.deadline) {
    let q = db
      .from("maps_prospects")
      .select("id, name, city, lat, lon, website, phone, email, list_ids, google_place_id, enriched_at")
      .eq("workspace_id", workspaceId)
      .eq("enrich_status", "pending")
      .or(`enriched_at.is.null,enriched_at.lt.${runStart}`);
    if (opts.listId) q = q.contains("list_ids", [opts.listId]);
    // Rien d'utile à faire sans Google pour ceux qui l'attendent déjà : on ne reprend que les nouveaux
    if (!google.available) q = q.is("enriched_at", null);
    const { data: rows } = await q.order("enriched_at", { ascending: true, nullsFirst: true }).limit(opts.batch ?? 36);
    if (!rows?.length) break;
    // Sites web lus en parallèle (petits lots), Google reste dans le quota grâce au compteur
    for (let i = 0; i < rows.length && Date.now() < opts.deadline; i += WEBSITE_CONCURRENCY)
      await Promise.all(
        (rows.slice(i, i + WEBSITE_CONCURRENCY) as PendingRow[]).map((r) =>
          enrichOne(r).catch(async (e) => {
            // Erreur inattendue : la fiche est marquée « échec » pour ne pas être reprise en boucle
            // (sinon elle bloquerait l'exécution entière et les listes suivantes)
            console.error("enrichOne", r.id, e);
            await db.from("maps_prospects").update({ enrich_status: "failed", enriched_at: new Date().toISOString() }).eq("id", r.id);
          }),
        ),
      );
    // Garde-fou : si le même lot revient sans avoir avancé, on arrête
    const sig = rows.map((r) => `${r.id}:${r.enriched_at ?? ""}`).join(",");
    if (sig === lastBatch) break;
    lastBatch = sig;
  }
  await google.save();
  await google.warnIfExhausted();
  await crawl.save();
  return { enriched: done, googleRemaining: google.remaining };
}

// ───────────── 3. Zone épuisée : découverte Google des établissements absents d'OpenStreetMap ─────────────

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const near = (a: { lat: number | null; lon: number | null }, b: { lat: number | null; lon: number | null }) =>
  a.lat == null || a.lon == null || b.lat == null || b.lon == null ? false : Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lon - b.lon) < 0.003; // ~200 m

const BD_MAX_PER_SEARCH = 100; // établissements par recherche Bright Data (borne le coût d'une collecte)
const SERPAPI_MAX_PAGES = 3; // 60 établissements par recherche au plus
const JOB_TIMEOUT_MS = 24 * 3_600_000; // collecte asynchrone abandonnée après 24 h (réservation rendue)

/** Connecteurs de découverte d'un espace : Google Places et ceux qui ont une clé. */
export async function loadDiscoverySources(db: SB, workspaceId: string) {
  const google = await GoogleBudget.load(db, workspaceId);
  const connectors = new Map<ConnectorId, ConnectorBudget>();
  for (const id of ["serpapi", "brightdata", "gmapsextractor", "octoparse"] as const) {
    const b = await ConnectorBudget.load(db, workspaceId, id);
    if (b.connected) connectors.set(id, b);
  }
  const available = (p: DiscoveryProvider) => (p === "google_places" ? google.available : !!connectors.get(p as ConnectorId)?.available);
  const connected = (p: DiscoveryProvider) => (p === "google_places" ? google.connected : connectors.has(p as ConnectorId));
  const save = async () => {
    await google.save();
    await google.warnIfExhausted();
    for (const b of connectors.values()) await b.save();
  };
  return { google, connectors, available, connected, anyConnected: google.connected || connectors.size > 0, save };
}

/**
 * Pour chaque liste dont tous les établissements OpenStreetMap ont été enrichis, cherche les établissements manquants
 * avec les connecteurs Maps, zone par zone et catégorie par catégorie. Chaque recherche est faite par le premier
 * connecteur disponible dans l'ordre de priorité (pays ou liste) ; un connecteur sans quota passe la main au suivant.
 * Sans aucun connecteur disponible, la liste reprend là où elle s'était arrêtée à la prochaine exécution
 * (le lendemain, ou le mois suivant quand les offres gratuites sont épuisées).
 * Un établissement qui correspond à une fiche OpenStreetMap (même nom, à moins de 200 m) la complète au lieu d'être ajouté.
 */
export async function discoverExhaustedLists(workspaceId: string, opts: { deadline: number; listId?: string }, db: SB = supabaseAdmin()) {
  const src = await loadDiscoverySources(db, workspaceId);
  if (!src.anyConnected) return { discovered: 0 };
  let lq = db.from("maps_lists").select("*").eq("workspace_id", workspaceId).eq("active", true).eq("google_discovery", true);
  if (opts.listId) lq = lq.eq("id", opts.listId);
  const { data: lists } = await lq.order("priority").order("created_at");
  let discovered = 0;

  for (const list of (lists ?? []) as MapsList[]) {
    if (Date.now() > opts.deadline) break;
    // Une découverte par recherche OpenStreetMap (re-cherche mensuelle des listes « Completed »)
    if (!list.last_run_at || (list.last_discovery_at && list.last_discovery_at >= list.last_run_at)) continue;
    // Zone épuisée = plus aucun établissement jamais passé à l'enrichissement. Ceux qui n'attendent plus que le quota
    // Google (déjà lus une fois) ne bloquent pas : les connecteurs suivants prennent le relais.
    const { count: pending } = await db.from("maps_prospects").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).contains("list_ids", [list.id]).eq("enrich_status", "pending").is("enriched_at", null);
    if (pending) continue; // la zone n'est pas encore épuisée

    const plan = await sourcePlan(db, list, src.connected);
    const prev = list.discovery_state ?? {};
    const state: DiscoveryState & Required<Pick<DiscoveryState, "run" | "done" | "jobs">> =
      prev.run === list.last_run_at ? { run: prev.run, done: { ...(prev.done ?? {}) }, jobs: { ...(prev.jobs ?? {}) }, osm: prev.osm } : { run: list.last_run_at, done: {}, jobs: {} };
    // OpenStreetMap placé après des connecteurs : seuls ceux du dessus travaillent tant qu'il n'a pas complété
    const osmPending = plan.osm && !plan.osmFirst && state.osm !== state.run;
    const order = osmPending ? plan.before : [...plan.before, ...plan.after];
    let osmTurn = false; // les connecteurs du dessus n'ont plus de quota : c'est au tour d'OpenStreetMap

    // Fiches déjà connues de la liste (pour éviter les doublons)
    const existing: { id: string; name: string; lat: number | null; lon: number | null; phone: string | null; email: string | null; website: string | null; google_place_id: string | null }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from("maps_prospects").select("id,name,lat,lon,phone,email,website,google_place_id").eq("workspace_id", workspaceId).contains("list_ids", [list.id]).range(from, from + 999);
      existing.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const byName = new Map<string, typeof existing>();
    for (const e of existing) byName.set(norm(e.name), [...(byName.get(norm(e.name)) ?? []), e]);
    const knownIds = new Set(existing.map((e) => e.google_place_id).filter(Boolean));

    const fresh = new Map<string, Found>();
    let completed = 0;
    const absorb = async (places: AnyPlace[], key: string, region: string | null, provider: DiscoveryProvider) => {
      for (const p of places) {
        if (knownIds.has(p.place_id) || fresh.has(p.place_id)) continue;
        const twin = byName.get(norm(p.name))?.find((e) => near(e, p));
        if (twin) {
          // Même établissement qu'une fiche existante : on complète ce qui manque
          const patch: Record<string, unknown> = { google_place_id: twin.google_place_id ?? p.place_id };
          if (!twin.phone && p.phone) Object.assign(patch, { phone: p.phone, phone_source: sourceOf(provider) });
          if (!twin.email && p.email) Object.assign(patch, { email: p.email, email_source: sourceOf(provider) });
          if (!twin.website && p.website) patch.website = p.website;
          await db.from("maps_prospects").update(patch).eq("id", twin.id);
          knownIds.add(p.place_id);
          if (patch.phone) completed++;
          continue;
        }
        if (list.phone_only && !p.phone) continue; // liste « avec téléphone uniquement »
        fresh.set(p.place_id, fromPlace(p, key, region, provider));
      }
    };

    let waiting = false; // recherche non terminée (quota, temps ou collecte en cours)
    const countryName = MAPS_COUNTRIES[list.country]?.label ?? list.country;
    outer: for (const z of placeLabels(list))
      for (const key of list.categories.filter((k) => k in MAPS_CATEGORIES)) {
        const pair = `${z.region ?? z.label}|${key}`;
        if (state.done[pair]) continue;
        if (Date.now() > opts.deadline) {
          waiting = true;
          break outer;
        }
        const c = MAPS_CATEGORIES[key];
        const search: Search = { term: c.googleQuery ?? c.label, place: z.label, country: list.country, countryName, max: BD_MAX_PER_SEARCH };

        // a) Collecte asynchrone déjà lancée (Bright Data, Octoparse) : on vient chercher le résultat
        const job = state.jobs[pair];
        if (job) {
          const b = src.connectors.get(job.p as ConnectorId);
          if (!b) {
            delete state.jobs[pair]; // connecteur déconnecté entre-temps
          } else {
            try {
              const places = job.p === "brightdata" ? await brightdataCollect(b.key!, job.id) : await octoparseCollect(b.key!, job.id);
              if (places) {
                b.adjust(places.length - job.reserved); // coût réel : un crédit / une ligne par établissement
                delete state.jobs[pair];
                state.done[pair] = job.p;
                await absorb(places, key, z.region, job.p);
                continue;
              }
              if (Date.now() - Date.parse(job.at) < JOB_TIMEOUT_MS) {
                waiting = true; // encore en cours : on reviendra
                continue;
              }
              b.adjust(-job.reserved);
              delete state.jobs[pair];
            } catch (e) {
              b.adjust(-job.reserved);
              delete state.jobs[pair];
              await b.fail(e);
            }
          }
        }

        // b) Connecteurs dans l'ordre de priorité : quota atteint ou erreur → on passe au suivant, et ainsi de suite
        let handled = false;
        for (const provider of order) {
          if (!src.available(provider)) continue; // non connecté, en panne, ou quota du jour / du mois atteint
          try {
            if (provider === "google_places") {
              const places = await discoverPlaces(src.google.key!, { query: `${search.term} ${z.label}`, includedType: c.google, regionCode: list.country }, src.google.take);
              await absorb(places, key, z.region, provider);
            } else {
              const b = src.connectors.get(provider as ConnectorId)!;
              if (provider === "serpapi" || provider === "gmapsextractor") {
                const pages = provider === "serpapi" ? SERPAPI_MAX_PAGES : 1;
                let fetched = 0;
                for (let page = 0; page < pages && b.take(1); page++) {
                  const r = provider === "serpapi" ? await serpapiPage(b.key!, search, page) : await gmapsExtractorPage(b.key!, search, page);
                  fetched++;
                  await absorb(r.places, key, z.region, provider);
                  if (!r.more) break;
                }
                if (!fetched) continue; // quota atteint juste avant : connecteur suivant
              } else {
                const reserved = b.take(provider === "octoparse" ? Math.min(BD_MAX_PER_SEARCH, OCTOPARSE_MAX_ROWS) : BD_MAX_PER_SEARCH);
                if (!reserved) continue;
                const id = await (provider === "brightdata" ? brightdataTrigger(b.key!, { ...search, max: reserved }) : octoparseTrigger(b.key!, workspaceId, { ...search, max: reserved })).catch((e) => {
                  b.adjust(-reserved); // collecte non lancée : rien n'est facturé
                  throw e;
                });
                state.jobs[pair] = { p: provider, id, at: new Date().toISOString(), reserved };
                waiting = true; // résultat à la prochaine exécution
                handled = true;
                break;
              }
            }
            state.done[pair] = provider;
            handled = true;
            break;
          } catch (e) {
            // Le service dit que le quota est épuisé : compteur au maximum pour le mois. Sinon : connecteur en panne.
            const budget = provider === "google_places" ? src.google : src.connectors.get(provider as ConnectorId)!;
            if (isQuotaError(e)) await budget.exhaust();
            else await budget.fail(e);
          }
        }
        if (!handled) {
          waiting = true; // aucun connecteur disponible : reprise à la prochaine exécution (demain, ou le mois suivant)
          if (osmPending) osmTurn = true;
        }
      }

    const { created } = await saveFound(db, list, [...fresh.values()]);
    discovered += created;
    // Tour d'OpenStreetMap : les connecteurs du dessus ont tout fait, ou n'ont plus de quota
    const allDone = !waiting && !Object.keys(state.jobs).length;
    if (osmPending && (allDone || osmTurn) && Date.now() < opts.deadline - 60_000) {
      try {
        const r = await runMapsList(list, db, { complement: true });
        discovered += r.created;
        state.osm = state.run;
        if (plan.after.length && !allDone) waiting = true; // les connecteurs du dessous reprennent à la prochaine exécution
      } catch (e) {
        console.error("OSM complement", list.id, errMsg(e));
        waiting = true;
      }
    } else if (osmPending) {
      waiting = true;
    }
    const finished = !waiting && !Object.keys(state.jobs).length && (!plan.osm || plan.osmFirst || state.osm === state.run);
    await db
      .from("maps_lists")
      .update({ discovery_state: state, ...(finished ? { last_discovery_at: new Date().toISOString() } : {}) })
      .eq("id", list.id);
    if (completed) console.info(`discoverExhaustedLists ${list.id}: ${completed} fiches complétées par les connecteurs`);
  }
  await src.save();
  return { discovered };
}

// ───────────── 4. Sourcing automatique, liste par liste selon la priorité ─────────────

const RESEARCH_AFTER_DAYS = 30; // une liste « Completed » est re-cherchée chaque mois (nouveaux établissements)

/** Une liste est « Completed » quand tout est cherché, enrichi et (si un connecteur de découverte est branché) découvert. */
/**
 * Liste « avec téléphone uniquement » : retire les établissements trouvés automatiquement pour lesquels aucune source
 * (OpenStreetMap, site web, Google, connecteurs) n'a donné de téléphone, une fois leur recherche de coordonnées terminée.
 * Les fiches déjà travaillées (statut autre que « Nouveau ») ou ajoutées à la main sont conservées ;
 * une fiche partagée avec une autre liste quitte seulement celle-ci.
 */
async function prunePhoneless(db: SB, list: MapsList) {
  if (!list.phone_only) return 0;
  let removed = 0;
  for (;;) {
    const { data } = await db
      .from("maps_prospects")
      .select("id,list_ids")
      .eq("workspace_id", list.workspace_id)
      .contains("list_ids", [list.id])
      .is("phone", null)
      .eq("origin", "scraping")
      .eq("status", "new")
      .in("enrich_status", ["done", "failed", "skipped"])
      .limit(500);
    if (!data?.length) break;
    const solo = data.filter((r) => (r.list_ids as string[]).length <= 1).map((r) => r.id);
    if (solo.length) await db.from("maps_prospects").delete().in("id", solo);
    for (const r of data.filter((r) => (r.list_ids as string[]).length > 1))
      await db.from("maps_prospects").update({ list_ids: (r.list_ids as string[]).filter((x) => x !== list.id) }).eq("id", r.id);
    removed += data.length;
    if (data.length < 500) break;
  }
  return removed;
}

async function refreshCompletion(db: SB, list: MapsList, discoveryConnected: boolean) {
  await prunePhoneless(db, list);
  const { data: fresh } = await db.from("maps_lists").select("last_run_at,last_discovery_at,completed_at,google_discovery").eq("id", list.id).single();
  if (!fresh?.last_run_at) return false;
  const { count: pending } = await db.from("maps_prospects").select("id", { count: "exact", head: true }).eq("workspace_id", list.workspace_id).contains("list_ids", [list.id]).eq("enrich_status", "pending");
  const discoveryDone = !fresh.google_discovery || !discoveryConnected || (!!fresh.last_discovery_at && fresh.last_discovery_at >= fresh.last_run_at);
  const done = !pending && discoveryDone;
  if (done && !fresh.completed_at) await db.from("maps_lists").update({ completed_at: new Date().toISOString() }).eq("id", list.id);
  return done;
}

/**
 * Sourcing automatique d'un espace (tâche de nuit, création de liste, « Mettre à jour maintenant ») :
 * les listes actives sont traitées par ordre de priorité ; chacune reçoit le temps et le quota disponibles
 * (recherche OpenStreetMap → sites web → Google → découverte) jusqu'à être « Completed », puis on passe à la suivante.
 * Une liste qui n'attend plus que Google (quota du mois atteint) laisse la place aux suivantes pour les étapes gratuites.
 * Les listes « Completed » sont re-cherchées une fois par mois pour trouver les nouveaux établissements.
 */
export async function autoSourceWorkspace(workspaceId: string, opts: { deadline: number; force?: string[] }, db: SB = supabaseAdmin()) {
  const { data } = await db.from("maps_lists").select("*").eq("workspace_id", workspaceId).eq("active", true).order("priority").order("created_at");
  const lists = (data ?? []) as MapsList[];
  const monthAgo = Date.now() - RESEARCH_AFTER_DAYS * 86_400_000;
  const report: { id: string; name: string; searched?: number; error?: string; completed: boolean }[] = [];

  const ordered = [...lists.filter((l) => !l.completed_at), ...lists.filter((l) => l.completed_at)];
  for (const [i, list] of ordered.entries()) {
    if (Date.now() > opts.deadline - 15_000) break;
    // Chaque liste a sa part du temps restant : une liste longue (milliers de sites à lire) ne bloque plus les suivantes.
    // Ce qu'elle n'a pas fini reprend à la prochaine exécution ; le temps qu'une liste n'utilise pas revient aux suivantes.
    const pendingLists = ordered.slice(i).filter((l) => !l.completed_at).length || 1;
    const listDeadline = Math.min(opts.deadline, Date.now() + Math.max(30_000, (opts.deadline - Date.now()) / pendingLists));
    const discoveryConnected = (await loadDiscoverySources(db, workspaceId)).anyConnected;
    const r: (typeof report)[number] = { id: list.id, name: list.name, completed: false };
    report.push(r);

    // Recherche OpenStreetMap : jamais faite, demandée, ou liste « Completed » depuis plus d'un mois
    const due = !list.last_run_at || opts.force?.includes(list.id) || (list.completed_at && Date.parse(list.last_run_at) < monthAgo);
    if (due) {
      try {
        const res = await runMapsList(list, db);
        r.searched = res.total;
        if (list.completed_at && res.created) await db.from("maps_lists").update({ completed_at: null }).eq("id", list.id); // nouveaux établissements à sourcer
      } catch (e) {
        r.error = errMsg(e);
        await db.from("maps_lists").update({ last_error: r.error, last_run_at: new Date().toISOString() }).eq("id", list.id);
        continue;
      }
    } else if (list.completed_at) {
      r.completed = true;
      continue;
    }

    // Découverte d'abord pour une liste vide ou épuisée (quota des connecteurs, rapide), puis lecture des sites
    if (Date.now() < listDeadline - 10_000) await discoverExhaustedLists(workspaceId, { deadline: listDeadline - 5_000, listId: list.id }, db);
    await enrichPending(workspaceId, { deadline: listDeadline - 10_000, listId: list.id }, db);
    if (Date.now() < listDeadline - 10_000) await discoverExhaustedLists(workspaceId, { deadline: listDeadline - 5_000, listId: list.id }, db);
    r.completed = await refreshCompletion(db, list, discoveryConnected);
  }
  return report;
}
