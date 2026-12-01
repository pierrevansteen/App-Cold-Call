import "server-only";
import { supabaseAdmin } from "../supabase/server";
import { notifyWorkspace } from "../notify";
import { keywordsFor, rolesForTitle, titleMatches } from "./roles";
import { detectLanguage, industryFromNaf, looksLikeAgency, sizeFromTranche } from "./taxonomy";
import { classifyCompanies } from "./classify";
import { fillApproaches } from "./approach";
import { companyKey, offerMatches, type Watchlist } from "./filter";
import {
  ADZUNA_COUNTRIES,
  JOOBLE_DAILY_LIMIT,
  bumpJoobleUsage,
  getSourceKeys,
  joobleUsedToday,
  resolveJoobleTarget,
  searchAdzuna,
  searchFranceTravail,
  searchJooble,
  throttle,
  type RawOffer,
} from "./sources";

const MAX_ADZUNA_CALLS = 70; // quota gratuit : 250 / jour, 25 / minute

export interface CollectReport {
  fetched: number;
  newOffers: number;
  newCompanies: number;
  errors: string[];
  sources?: string[];
}

const SOURCE_NAME: Record<string, string> = { france_travail: "France Travail", adzuna: "Adzuna", jooble: "Jooble" };

/** Temps maximal passé à interroger les sources, pour laisser le temps d'enregistrer avant la limite Vercel de 5 min. */
const QUERY_PHASE_MS = 150_000;

/**
 * Collecte d'un espace (tâche de nuit et « Mettre à jour maintenant ») : interroge les sources pour chaque liste suivie active,
 * garde les offres dont l'intitulé correspond à un profil FLUGIA et qui passent les filtres,
 * crée les entreprises (dédoublonnées) et les offres, et note le contact recruteur s'il est publié.
 *
 * Bornée dans le temps : les sources sont interrogées en parallèle (chacune à son rythme et dans son quota)
 * pendant QUERY_PHASE_MS au plus. Les requêtes non faites reprennent à la collecte suivante, là où elles s'étaient arrêtées
 * (curseur par source dans integrations.config.cursor). Une source en panne n'arrête jamais les autres.
 */
export async function collectWorkspace(workspaceId: string, opts: { days?: number; deadline?: number } = {}): Promise<CollectReport> {
  const started = Date.now();
  const deadline = opts.deadline ?? started + 270_000;
  const db = supabaseAdmin();
  const report: CollectReport = { fetched: 0, newOffers: 0, newCompanies: 0, errors: [] };
  const { data: wls } = await db.from("prospect_watchlists").select("*").eq("workspace_id", workspaceId).eq("active", true);
  const watchlists = (wls ?? []) as Watchlist[];
  if (!watchlists.length) return report;

  const keys = await getSourceKeys(workspaceId);
  if (!keys.franceTravail && !keys.adzuna && !keys.jooble) {
    const msg = "Aucune source d'offres configurée : ajoutez vos clés France Travail, Adzuna ou Jooble dans Réglages › Intégrations.";
    await db.from("prospect_watchlists").update({ last_error: msg, last_run_at: new Date().toISOString(), last_run_new: 0 }).eq("workspace_id", workspaceId);
    report.errors.push(msg);
    return report;
  }

  // Les mots-clés sont interrogés à tour de rôle sur plusieurs collectes : on remonte toujours 7 jours
  // (les offres déjà connues sont ignorées), pour qu'aucune offre ne passe entre deux passages.
  const days = opts.days ?? 7;

  // 1. Requêtes uniques (source × pays × mot-clé), regroupées par source
  const lanes: Record<RawOffer["source"], { country: string; keyword: string }[]> = { france_travail: [], adzuna: [], jooble: [] };
  const seen = new Set<string>();
  const add = (source: RawOffer["source"], country: string, keyword: string) => {
    const k = `${source}|${country}|${keyword.toLowerCase()}`;
    if (!seen.has(k)) {
      seen.add(k);
      lanes[source].push({ country, keyword });
    }
  };
  for (const w of watchlists)
    for (const country of w.countries)
      for (const keyword of keywordsFor(w.roles, w.keywords, country)) {
        if (country === "fr" && keys.franceTravail && /^[\x00-\x7FÀ-ÿ' -]+$/.test(keyword)) add("france_travail", country, keyword);
        if (keys.adzuna && ADZUNA_COUNTRIES.has(country)) add("adzuna", country, keyword);
        if (keys.jooble && resolveJoobleTarget(country, keys.jooble.keys)) add("jooble", country, keyword);
      }

  // 2. Interrogation des sources : une « voie » par source, en parallèle ; chacune reprend à son curseur
  const raw = new Map<string, RawOffer>();
  let joobleUsage = keys.jooble?.usage ?? {};
  const failures = new Set<string>();
  const cursors = await loadCursors(db, workspaceId);
  const queryEnd = Math.min(started + QUERY_PHASE_MS, deadline - 90_000);
  const noteError = (source: string, e: unknown, keyCountry?: string) => {
    const msg = e instanceof Error ? e.message : String(e);
    if (/identifiants|quota|clé refusée/i.test(msg)) failures.add(source === "jooble" ? `jooble|${keyCountry}` : source);
    if (!report.errors.includes(msg)) report.errors.push(msg);
  };

  const runLane = async (source: RawOffer["source"]) => {
    const list = lanes[source];
    if (!list.length) return;
    let i = (cursors[source] ?? 0) % list.length;
    let calls = 0;
    for (let done = 0; done < list.length && Date.now() < queryEnd; done++, i = (i + 1) % list.length) {
      const q = list[i];
      try {
        let found: RawOffer[] = [];
        if (source === "france_travail") {
          if (failures.has("france_travail")) break;
          found = await searchFranceTravail(keys.franceTravail!, q.keyword, days);
        } else if (source === "jooble") {
          // Une clé par pays (le Luxembourg passe par la clé France), 100 requêtes / jour / clé
          const t = resolveJoobleTarget(q.country, keys.jooble!.keys)!;
          if (failures.has(`jooble|${t.keyCountry}`) || joobleUsedToday(joobleUsage, t.keyCountry) >= JOOBLE_DAILY_LIMIT) continue;
          joobleUsage = bumpJoobleUsage(joobleUsage, t.keyCountry);
          try {
            found = await searchJooble(t, q.country, q.keyword, days);
          } catch (e) {
            noteError(source, e, t.keyCountry);
          }
          await throttle(300);
        } else {
          if (calls >= MAX_ADZUNA_CALLS || failures.has("adzuna")) break;
          calls++;
          found = await searchAdzuna(keys.adzuna!, q.country, q.keyword, days);
          await throttle(2600); // 25 appels / minute maximum
        }
        for (const o of found) if (titleMatches(o.title, q.keyword)) raw.set(`${o.source}|${o.externalId}`, o);
      } catch (e) {
        noteError(source, e);
      }
    }
    cursors[source] = i; // la prochaine collecte reprend ici
  };
  await Promise.all((Object.keys(lanes) as RawOffer["source"][]).map((s) => runLane(s).catch((e) => noteError(s, e))));
  await saveCursors(db, workspaceId, cursors);

  report.sources = (Object.keys(lanes) as RawOffer["source"][]).filter((s) => lanes[s].length);
  if (report.errors.length) {
    const ok = report.sources.filter((s) => ![...failures].some((f) => f.startsWith(s)));
    await notifyWorkspace(
      workspaceId,
      `Prospects - Recrutement : ${report.errors.join(" · ")}${ok.length ? ` Les autres sources (${ok.map((s) => SOURCE_NAME[s]).join(", ")}) ont fonctionné.` : ""} Vérifiez Réglages › Intégrations.`,
    ).catch(() => undefined);
  }
  if (keys.jooble) await saveJoobleUsage(db, workspaceId, joobleUsage);
  report.fetched = raw.size;
  if (!raw.size) return finish(db, watchlists, report);

  // 3. Offres déjà connues
  const offers = [...raw.values()];
  const known = new Set<string>();
  for (let i = 0; i < offers.length; i += 300) {
    const slice = offers.slice(i, i + 300);
    const { data } = await db
      .from("job_offers")
      .select("source,external_id")
      .eq("workspace_id", workspaceId)
      .in("external_id", slice.map((o) => o.externalId));
    for (const r of data ?? []) known.add(`${r.source}|${r.external_id}`);
  }
  const fresh = offers.filter((o) => !known.has(`${o.source}|${o.externalId}`));
  if (!fresh.length) return finish(db, watchlists, report);

  // 4. Entreprises : existantes, sinon données officielles, sinon classement IA
  type Co = { id?: string; name: string; key: string; industry: string | null; industry_label: string | null; size: string | null; is_agency: boolean; country: string; city: string | null; website: string | null; sample: string };
  const companies = new Map<string, Co>();
  for (const o of fresh) {
    const key = companyKey(o.companyName) || o.companyName.toLowerCase();
    const prev = companies.get(key);
    companies.set(key, {
      name: prev?.name ?? o.companyName.trim(),
      key,
      industry: prev?.industry ?? industryFromNaf(o.naf),
      industry_label: prev?.industry_label ?? o.industryLabel,
      size: prev?.size ?? sizeFromTranche(o.sizeLabel),
      is_agency: (prev?.is_agency ?? false) || looksLikeAgency(o.companyName, o.naf),
      country: prev?.country ?? o.country,
      city: prev?.city ?? o.location,
      website: prev?.website ?? o.companyWebsite,
      sample: prev?.sample ?? `${o.title} — ${o.description}`,
    });
  }
  const keysList = [...companies.keys()];
  for (let i = 0; i < keysList.length; i += 300) {
    const { data } = await db
      .from("prospect_companies")
      .select("id,name_key,industry,size,is_agency")
      .eq("workspace_id", workspaceId)
      .in("name_key", keysList.slice(i, i + 300));
    for (const r of data ?? []) {
      const c = companies.get(r.name_key)!;
      c.id = r.id;
      c.industry = r.industry ?? c.industry;
      c.size = r.size ?? c.size;
      c.is_agency = r.is_agency || c.is_agency;
    }
  }
  const unknown = [...companies.values()].filter((c) => !c.id && (!c.industry || !c.size));
  // Classement IA borné dans le temps : ce qui n'est pas classé garde « secteur / taille inconnus »
  const guesses = Date.now() < deadline - 60_000 ? await classifyCompanies(unknown.map((c) => ({ key: c.key, name: c.name, sample: c.sample })), { deadline: deadline - 60_000 }) : {};
  for (const c of unknown) {
    const g = guesses[c.key];
    if (!g) continue;
    c.industry ??= g.industry;
    c.size ??= g.size;
    c.is_agency ||= g.is_agency;
  }

  // 5. Filtres de chaque liste
  const kept: { o: RawOffer; co: Co; lists: string[]; roles: string[]; language: string | null }[] = [];
  for (const o of fresh) {
    const co = companies.get(companyKey(o.companyName) || o.companyName.toLowerCase())!;
    const roles = rolesForTitle(o.title);
    const language = o.source === "france_travail" ? "fr" : detectLanguage(`${o.title} ${o.description}`);
    const lists = watchlists
      .filter((w) =>
        offerMatches(w, {
          country: o.country,
          language,
          industry: co.industry,
          size: co.size,
          isAgency: co.is_agency,
          roles,
          keywordHit: w.keywords.some((k) => titleMatches(o.title, k)),
        }),
      )
      .map((w) => w.id);
    if (lists.length) kept.push({ o, co, lists, roles, language });
  }

  // 6. Enregistrement
  const now = new Date().toISOString();
  const toCreate = [...new Map(kept.filter((k) => !k.co.id).map((k) => [k.co.key, k.co])).values()];
  for (let i = 0; i < toCreate.length; i += 200) {
    const { data, error } = await db
      .from("prospect_companies")
      .upsert(
        toCreate.slice(i, i + 200).map((c) => ({
          workspace_id: workspaceId,
          name: c.name,
          name_key: c.key,
          industry: c.industry,
          industry_label: c.industry_label,
          size: c.size,
          is_agency: c.is_agency,
          country: c.country,
          city: c.city,
          website: c.website,
          last_offer_at: now,
        })),
        { onConflict: "workspace_id,name_key" },
      )
      .select("id,name_key");
    if (error) report.errors.push(error.message);
    for (const r of data ?? []) companies.get(r.name_key)!.id = r.id;
    report.newCompanies += data?.length ?? 0;
  }
  const touched = [...new Set(kept.map((k) => k.co.id).filter(Boolean))] as string[];
  if (touched.length) await db.from("prospect_companies").update({ last_offer_at: now }).in("id", touched);

  const rows = kept
    .filter((k) => k.co.id)
    .map(({ o, co, lists, roles, language }) => ({
      workspace_id: workspaceId,
      company_id: co.id!,
      watchlist_ids: lists,
      source: o.source,
      external_id: o.externalId,
      title: o.title,
      description: o.description.slice(0, 6000),
      url: o.url,
      location: o.location,
      country: o.country,
      language,
      flugia_roles: roles,
      contract: o.contract,
      published_at: o.publishedAt,
      contact_name: o.contactName,
      contact_email: o.contactEmail,
      contact_phone: o.contactPhone,
    }));
  const newIds: string[] = [];
  for (let i = 0; i < rows.length; i += 200) {
    const { data, error } = await db
      .from("job_offers")
      .upsert(rows.slice(i, i + 200), { onConflict: "workspace_id,source,external_id", ignoreDuplicates: true })
      .select("id");
    if (error) report.errors.push(error.message);
    report.newOffers += data?.length ?? 0;
    newIds.push(...(data ?? []).map((r) => r.id as string));
  }

  // 6 bis. Approche commerciale suggérée pour les nouvelles offres (les plus récentes d'abord, plafonnée pour tenir le temps d'exécution)
  // (l'approche reste disponible à la demande sur chaque offre si le temps manque ici)
  if (Date.now() < deadline - 45_000)
    try {
      await fillApproaches(newIds.slice(0, 40));
    } catch (e) {
      console.error("fillApproaches", e);
    }

  // 7. Contact recruteur publié dans l'offre (France Travail)
  const contacts = rows.filter((r) => r.contact_name && (r.contact_email || r.contact_phone));
  if (contacts.length)
    await db.from("prospect_contacts").upsert(
      contacts.map((r) => ({
        workspace_id: workspaceId,
        company_id: r.company_id,
        full_name: r.contact_name!.replace(/^(M\.|Mme|Madame|Monsieur)\s+/i, "").trim() || r.contact_name!,
        job_title: "Contact de l'offre",
        email: r.contact_email,
        phone: r.contact_phone,
        source: "france_travail",
        external_id: (r.contact_email ?? r.contact_phone ?? r.contact_name)!.toLowerCase(),
        revealed: true,
      })),
      { onConflict: "company_id,source,external_id", ignoreDuplicates: true },
    );

  return finish(db, watchlists, report, kept);
}

/** Curseurs de reprise par source (integrations.config.cursor) : où la collecte précédente s'est arrêtée. */
async function loadCursors(db: ReturnType<typeof supabaseAdmin>, workspaceId: string): Promise<Partial<Record<RawOffer["source"], number>>> {
  const { data } = await db.from("integrations").select("provider,config").eq("workspace_id", workspaceId).in("provider", ["france_travail", "adzuna", "jooble"]);
  return Object.fromEntries((data ?? []).map((r) => [r.provider, Number((r.config as { cursor?: number } | null)?.cursor ?? 0)]));
}
async function saveCursors(db: ReturnType<typeof supabaseAdmin>, workspaceId: string, cursors: Partial<Record<RawOffer["source"], number>>) {
  const { data } = await db.from("integrations").select("provider,config").eq("workspace_id", workspaceId).in("provider", ["france_travail", "adzuna", "jooble"]);
  for (const r of data ?? []) {
    const c = cursors[r.provider as RawOffer["source"]];
    if (c === undefined) continue;
    await db.from("integrations").update({ config: { ...((r.config as Record<string, unknown>) ?? {}), cursor: c } }).eq("workspace_id", workspaceId).eq("provider", r.provider);
  }
}

/** Enregistre le compteur quotidien Jooble (integrations.config.usage) sans toucher aux clés. */
async function saveJoobleUsage(db: ReturnType<typeof supabaseAdmin>, workspaceId: string, usage: Record<string, unknown>) {
  const { data } = await db.from("integrations").select("config").eq("workspace_id", workspaceId).eq("provider", "jooble").maybeSingle();
  if (!data) return;
  await db
    .from("integrations")
    .update({ config: { ...((data.config as Record<string, unknown>) ?? {}), usage } })
    .eq("workspace_id", workspaceId)
    .eq("provider", "jooble");
}

async function finish(
  db: ReturnType<typeof supabaseAdmin>,
  watchlists: Watchlist[],
  report: CollectReport,
  kept: { lists: string[] }[] = [],
) {
  const now = new Date().toISOString();
  for (const w of watchlists)
    await db
      .from("prospect_watchlists")
      .update({ last_run_at: now, last_run_new: kept.filter((k) => k.lists.includes(w.id)).length, last_error: report.errors.length ? `${report.errors.join(" · ")}${report.fetched ? " — les autres sources ont fonctionné." : ""}` : null })
      .eq("id", w.id);
  return report;
}

/** Collecte de tous les espaces qui ont au moins une liste active (tâche planifiée quotidienne). */
export async function collectAll() {
  const { data } = await supabaseAdmin().from("prospect_watchlists").select("workspace_id").eq("active", true);
  const out: Record<string, CollectReport> = {};
  const workspaces = [...new Set((data ?? []).map((r) => r.workspace_id as string))];
  const end = Date.now() + 280_000; // limite Vercel : 300 s pour toute la tâche
  for (const [i, ws] of workspaces.entries()) {
    const share = (end - Date.now()) / (workspaces.length - i); // temps restant partagé entre les espaces
    if (share < 120_000) break; // le reste passera à la prochaine collecte
    try {
      out[ws] = await collectWorkspace(ws, { deadline: Date.now() + share });
    } catch (e) {
      out[ws] = { fetched: 0, newOffers: 0, newCompanies: 0, errors: [e instanceof Error ? e.message : String(e)] };
    }
  }
  return out;
}
