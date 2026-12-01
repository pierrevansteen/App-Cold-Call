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
// - Google Places : plafond mensuel GOOGLE_MONTHLY_LIMIT, partagé par tout l'espace (enrichissement + découverte).
// Une source en panne est signalée (cloche de notifications) et n'arrête jamais les autres.

import "server-only";
import { supabaseAdmin } from "../../supabase/server";
import { notifyWorkspace } from "../../notify";
import { MAPS_CATEGORIES, categoryFromOsmTags } from "./categories";
import { overpass, osmFields, resolveCityArea, normalizePhone } from "./osm";
import { findContactOnWebsite } from "./website";
import { findPlace, discoverPlaces, type GooglePlace } from "./google";
import { zoneCodes, zoneLabel, ZONES, type MapsCountry } from "./zones";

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
  last_run_at?: string | null;
  last_discovery_at?: string | null;
  priority?: number;
  completed_at?: string | null;
  active?: boolean;
}

const MAX_PER_RUN = 5000; // garde-fou par exécution de liste
/**
 * Requêtes Google Places par mois et par espace. Les champs demandés (téléphone, site) relèvent de la tranche
 * « Text Search Enterprise », gratuite jusqu'à 1 000 requêtes par mois : on s'arrête avant, avec une marge.
 */
export const GOOGLE_MONTHLY_LIMIT = 900;
const OVERPASS_PAUSE_MS = 1500; // entre deux requêtes Overpass (usage raisonnable des serveurs publics)
const WEBSITE_CONCURRENCY = 6;

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const errMsg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const month = () => new Date().toISOString().slice(0, 7);

async function getIntegration(db: SB, workspaceId: string, provider: string) {
  const { data } = await db.from("integrations").select("access_token, config").eq("workspace_id", workspaceId).eq("provider", provider).maybeSingle();
  return data as { access_token: string | null; config: Record<string, unknown> | null } | null;
}

/** Enregistre l'état d'une source (dernière erreur, dernier succès) sans toucher au reste de sa configuration. */
async function setSourceHealth(db: SB, workspaceId: string, provider: "osm" | "google_places", error: string | null) {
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
  phone_source: "osm" | "google" | null;
  email_source: "osm" | null;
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

const fromGoogle = (p: GooglePlace, category: string, region: string | null): Found => ({
  google_place_id: p.place_id,
  osm_id: null,
  name: p.name,
  category,
  phone: p.phone,
  email: null,
  website: p.website,
  address: p.address,
  postcode: p.postcode,
  city: p.city,
  region,
  lat: p.lat,
  lon: p.lon,
  details: {},
  phone_source: p.phone ? "google" : null,
  email_source: null,
});

/** Exécute une liste : OpenStreetMap, bascule Google si besoin, enregistrement sans doublons. */
export async function runMapsList(list: MapsList, db: SB = supabaseAdmin()) {
  const osmRow = await getIntegration(db, list.workspace_id, "osm");
  const endpoint = (osmRow?.config?.endpoint as string | null | undefined) ?? null;
  const google = await GoogleBudget.load(db, list.workspace_id);
  const categories = list.categories.filter((k) => k in MAPS_CATEGORIES);
  if (!categories.length) throw new Error("Choisissez au moins une catégorie");

  const found = new Map<string, Found>();
  const osmErrors: string[] = [];
  const fallback: { label: string; region: string | null }[] = [];

  // Zones : communes si renseignées (plus précis), sinon provinces / régions de la liste blanche
  const zones: { selector: string | null; region: string | null; label: string }[] = [];
  if (list.cities.length) {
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
      zones.push({ selector: `area["ISO3166-2"="${code}"]["boundary"="administrative"]`, region: code, label: zoneLabel(code) });
  }
  if (!zones.length && !fallback.length) throw new Error("Choisissez au moins une province/région ou une commune");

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
  if (osmErrors.length) {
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
          for (const p of places) if (!found.has(`g:${p.place_id}`)) found.set(`g:${p.place_id}`, fromGoogle(p, key, z.region));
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

  const { created, total } = await saveFound(db, list, [...found.values()]);
  await google.save();
  await google.warnIfExhausted();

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
      const c = await findContactOnWebsite(website);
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
              const c = await findContactOnWebsite(website);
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
      await Promise.all((rows.slice(i, i + WEBSITE_CONCURRENCY) as PendingRow[]).map((r) => enrichOne(r).catch((e) => console.error("enrichOne", e))));
  }
  await google.save();
  await google.warnIfExhausted();
  return { enriched: done, googleRemaining: google.remaining };
}

// ───────────── 3. Zone épuisée : découverte Google des établissements absents d'OpenStreetMap ─────────────

const norm = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
const near = (a: { lat: number | null; lon: number | null }, b: { lat: number | null; lon: number | null }) =>
  a.lat == null || a.lon == null || b.lat == null || b.lon == null ? false : Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lon - b.lon) < 0.003; // ~200 m

/**
 * Pour chaque liste dont tous les établissements OpenStreetMap ont été enrichis, cherche dans Google Places ceux qui manquent.
 * Une fois par recherche OpenStreetMap, dans le quota restant.
 * Un établissement Google qui correspond à une fiche OpenStreetMap (même nom, à moins de 200 m) la complète au lieu d'être ajouté.
 */
export async function discoverExhaustedLists(workspaceId: string, opts: { deadline: number; listId?: string }, db: SB = supabaseAdmin()) {
  const google = await GoogleBudget.load(db, workspaceId);
  if (!google.available) return { discovered: 0 };
  let lq = db.from("maps_lists").select("*").eq("workspace_id", workspaceId).eq("active", true).eq("google_discovery", true);
  if (opts.listId) lq = lq.eq("id", opts.listId);
  const { data: lists } = await lq.order("priority").order("created_at");
  let discovered = 0;

  for (const list of (lists ?? []) as MapsList[]) {
    if (Date.now() > opts.deadline || !google.available) break;
    // Une découverte par recherche OpenStreetMap (re-cherche mensuelle des listes « Completed »)
    if (!list.last_run_at || (list.last_discovery_at && list.last_discovery_at >= list.last_run_at)) continue;
    const { count: pending } = await db.from("maps_prospects").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).contains("list_ids", [list.id]).eq("enrich_status", "pending");
    if (pending) continue; // la zone n'est pas encore épuisée

    // Fiches déjà connues de la liste (pour éviter les doublons avec OpenStreetMap)
    const existing: { id: string; name: string; lat: number | null; lon: number | null; phone: string | null; website: string | null; google_place_id: string | null }[] = [];
    for (let from = 0; ; from += 1000) {
      const { data } = await db.from("maps_prospects").select("id,name,lat,lon,phone,website,google_place_id").eq("workspace_id", workspaceId).contains("list_ids", [list.id]).range(from, from + 999);
      existing.push(...(data ?? []));
      if (!data || data.length < 1000) break;
    }
    const byName = new Map<string, typeof existing>();
    for (const e of existing) byName.set(norm(e.name), [...(byName.get(norm(e.name)) ?? []), e]);
    const knownIds = new Set(existing.map((e) => e.google_place_id).filter(Boolean));

    const fresh = new Map<string, Found>();
    let completed = 0;
    let interrupted = false;
    outer: for (const z of placeLabels(list))
      for (const key of list.categories.filter((k) => k in MAPS_CATEGORIES)) {
        if (Date.now() > opts.deadline || !google.available) {
          interrupted = true; // reprise à la prochaine exécution (temps ou quota épuisé)
          break outer;
        }
        const c = MAPS_CATEGORIES[key];
        const places = await discoverPlaces(google.key!, { query: `${c.googleQuery ?? c.label} ${z.label}`, includedType: c.google, regionCode: list.country }, google.take).catch(async (e) => {
          await google.fail(e);
          return [] as GooglePlace[];
        });
        for (const p of places) {
          if (knownIds.has(p.place_id) || fresh.has(p.place_id)) continue;
          const twin = byName.get(norm(p.name))?.find((e) => near(e, p));
          if (twin) {
            // Même établissement qu'une fiche OpenStreetMap : on complète ce qui manque
            const patch: Record<string, unknown> = { google_place_id: twin.google_place_id ?? p.place_id };
            if (!twin.phone && p.phone) Object.assign(patch, { phone: p.phone, phone_source: "google" });
            if (!twin.website && p.website) patch.website = p.website;
            await db.from("maps_prospects").update(patch).eq("id", twin.id);
            knownIds.add(p.place_id);
            if (patch.phone) completed++;
            continue;
          }
          fresh.set(p.place_id, fromGoogle(p, key, z.region));
        }
      }

    const { created } = await saveFound(db, list, [...fresh.values()]);
    discovered += created;
    if (!interrupted && google.available) await db.from("maps_lists").update({ last_discovery_at: new Date().toISOString() }).eq("id", list.id);
    if (completed) console.info(`discoverExhaustedLists ${list.id}: ${completed} fiches OpenStreetMap complétées par Google`);
  }
  await google.save();
  await google.warnIfExhausted();
  return { discovered };
}

// ───────────── 4. Sourcing automatique, liste par liste selon la priorité ─────────────

const RESEARCH_AFTER_DAYS = 30; // une liste « Completed » est re-cherchée chaque mois (nouveaux établissements)

/** Une liste est « Completed » quand tout est cherché, enrichi et (si Google est connecté) découvert. */
async function refreshCompletion(db: SB, list: MapsList, google: GoogleBudget) {
  const { data: fresh } = await db.from("maps_lists").select("last_run_at,last_discovery_at,completed_at,google_discovery").eq("id", list.id).single();
  if (!fresh?.last_run_at) return false;
  const { count: pending } = await db.from("maps_prospects").select("id", { count: "exact", head: true }).eq("workspace_id", list.workspace_id).contains("list_ids", [list.id]).eq("enrich_status", "pending");
  const discoveryDone = !fresh.google_discovery || !google.connected || (!!fresh.last_discovery_at && fresh.last_discovery_at >= fresh.last_run_at);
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
  for (const list of ordered) {
    if (Date.now() > opts.deadline - 15_000) break;
    const google = await GoogleBudget.load(db, workspaceId);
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

    await enrichPending(workspaceId, { deadline: opts.deadline - 10_000, listId: list.id }, db);
    if (Date.now() < opts.deadline - 10_000) await discoverExhaustedLists(workspaceId, { deadline: opts.deadline - 5_000, listId: list.id }, db);
    r.completed = await refreshCompletion(db, list, google);
  }
  return report;
}
