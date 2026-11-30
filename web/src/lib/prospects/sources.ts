import "server-only";
import { supabaseAdmin } from "../supabase/server";
import { significantWords } from "./roles";

/** Offre normalisée, quelle que soit la source. */
export interface RawOffer {
  source: "france_travail" | "adzuna" | "jooble";
  externalId: string;
  title: string;
  description: string;
  url: string | null;
  location: string | null;
  country: string;
  companyName: string;
  companyWebsite: string | null;
  naf: string | null;
  industryLabel: string | null;
  sizeLabel: string | null;
  contract: string | null;
  publishedAt: string | null;
  contactName: string | null;
  contactEmail: string | null;
  contactPhone: string | null;
}

export interface SourceKeys {
  franceTravail: { clientId: string; clientSecret: string } | null;
  adzuna: { appId: string; appKey: string } | null;
  lusha: { apiKey: string } | null;
  /** Une clé par pays : chaque clé ne fonctionne que sur le domaine Jooble de son pays. */
  jooble: { keys: JoobleKeys; usage: JoobleUsage } | null;
}

/** Clés de l'espace (Réglages › Intégrations), sinon clés globales de l'application (variables d'environnement). */
export async function getSourceKeys(workspaceId: string): Promise<SourceKeys> {
  const { data } = await supabaseAdmin()
    .from("integrations")
    .select("provider,access_token,config")
    .eq("workspace_id", workspaceId)
    .in("provider", ["france_travail", "adzuna", "lusha", "jooble"]);
  const by = Object.fromEntries((data ?? []).map((r) => [r.provider, r as { access_token: string | null; config: Record<string, string> }]));
  const ftId = by.france_travail?.config?.client_id ?? process.env.FRANCE_TRAVAIL_CLIENT_ID;
  const ftSecret = by.france_travail?.access_token ?? process.env.FRANCE_TRAVAIL_CLIENT_SECRET;
  const azId = by.adzuna?.config?.app_id ?? process.env.ADZUNA_APP_ID;
  const azKey = by.adzuna?.access_token ?? process.env.ADZUNA_APP_KEY;
  const lusha = by.lusha?.access_token ?? process.env.LUSHA_API_KEY;
  const joobleKeys = parseJoobleKeys(by.jooble?.access_token ?? null);
  return {
    franceTravail: ftId && ftSecret ? { clientId: ftId, clientSecret: ftSecret } : null,
    adzuna: azId && azKey ? { appId: azId, appKey: azKey } : null,
    lusha: lusha ? { apiKey: lusha } : null,
    jooble: Object.keys(joobleKeys).length
      ? { keys: joobleKeys, usage: ((by.jooble?.config as unknown as { usage?: JoobleUsage })?.usage ?? {}) }
      : null,
  };
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

// ───────────── France Travail (France) ─────────────
// https://francetravail.io › API Offres d'emploi v2 (gratuite, clé « client credentials »)

let ftToken: { value: string; exp: number; id: string } | null = null;

export async function franceTravailToken(k: NonNullable<SourceKeys["franceTravail"]>) {
  if (ftToken && ftToken.id === k.clientId && ftToken.exp > Date.now() + 30_000) return ftToken.value;
  const res = await fetch("https://entreprise.francetravail.fr/connexion/oauth2/access_token?realm=%2Fpartenaire", {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      grant_type: "client_credentials",
      client_id: k.clientId,
      client_secret: k.clientSecret,
      scope: "api_offresdemploiv2 o2dsoffre",
    }),
  });
  if (!res.ok) throw new Error(`France Travail : identifiants refusés (${res.status})`);
  const json = (await res.json()) as { access_token: string; expires_in: number };
  ftToken = { value: json.access_token, exp: Date.now() + json.expires_in * 1000, id: k.clientId };
  return json.access_token;
}

interface FtOffer {
  id: string;
  intitule: string;
  description?: string;
  dateCreation?: string;
  lieuTravail?: { libelle?: string };
  entreprise?: { nom?: string; url?: string };
  secteurActivite?: string;
  secteurActiviteLibelle?: string;
  trancheEffectifEtab?: string;
  typeContratLibelle?: string;
  origineOffre?: { urlOrigine?: string };
  contact?: { nom?: string; courriel?: string; telephone?: string };
}

/** Offres publiées depuis `days` jours (1, 3, 7, 14 ou 31) contenant les mots du mot-clé. */
export async function searchFranceTravail(k: NonNullable<SourceKeys["franceTravail"]>, keyword: string, days: number): Promise<RawOffer[]> {
  const token = await franceTravailToken(k);
  const publieeDepuis = [1, 3, 7, 14, 31].find((d) => d >= days) ?? 31;
  const motsCles = significantWords(keyword).join(",");
  if (!motsCles) return [];
  const out: RawOffer[] = [];
  let retries = 0;
  for (let start = 0; start < 450; start += 150) {
    const url = `https://api.francetravail.io/partenaire/offresdemploi/v2/offres/search?${new URLSearchParams({
      motsCles,
      publieeDepuis: String(publieeDepuis),
      range: `${start}-${start + 149}`,
      sort: "1",
    })}`;
    const res = await fetch(url, { headers: { Authorization: `Bearer ${token}`, Accept: "application/json" } });
    if (res.status === 204) break;
    if (res.status === 429 && retries++ < 3) {
      await sleep(1500);
      start -= 150;
      continue;
    }
    if (!res.ok && res.status !== 206) throw new Error(`France Travail ${res.status}`);
    const json = (await res.json()) as { resultats?: FtOffer[] };
    for (const o of json.resultats ?? []) {
      if (!o.entreprise?.nom) continue; // offre anonyme : pas exploitable en prospection
      out.push({
        source: "france_travail",
        externalId: o.id,
        title: o.intitule,
        description: o.description ?? "",
        url: o.origineOffre?.urlOrigine ?? `https://candidat.francetravail.fr/offres/recherche/detail/${o.id}`,
        location: o.lieuTravail?.libelle ?? null,
        country: "fr",
        companyName: o.entreprise.nom,
        companyWebsite: o.entreprise.url ?? null,
        naf: o.secteurActivite ?? null,
        industryLabel: o.secteurActiviteLibelle ?? null,
        sizeLabel: o.trancheEffectifEtab ?? null,
        contract: o.typeContratLibelle ?? null,
        publishedAt: o.dateCreation ?? null,
        contactName: o.contact?.nom ?? null,
        contactEmail: o.contact?.courriel ?? null,
        contactPhone: o.contact?.telephone ?? null,
      });
    }
    if (res.status !== 206) break; // 206 = d'autres pages existent
    await sleep(120); // 10 appels / seconde maximum
  }
  return out;
}

// ───────────── Adzuna (Belgique, France, Suisse) ─────────────
// https://developer.adzuna.com (gratuit : 25 appels / minute, 250 / jour)

interface AzOffer {
  id: string | number;
  title: string;
  description?: string;
  created?: string;
  redirect_url?: string;
  company?: { display_name?: string };
  location?: { display_name?: string };
  contract_type?: string;
  category?: { label?: string };
}

export const ADZUNA_COUNTRIES = new Set(["fr", "be", "ch"]);

const strip = (s: string) =>
  s
    .replace(/<[^>]+>/g, " ")
    .replace(/&nbsp;/g, " ")
    .replace(/&#39;|&apos;/g, "'")
    .replace(/&quot;/g, '"')
    .replace(/&amp;/g, "&")
    .replace(/\s+/g, " ")
    .trim();

export async function searchAdzuna(k: NonNullable<SourceKeys["adzuna"]>, country: string, keyword: string, days: number): Promise<RawOffer[]> {
  if (!ADZUNA_COUNTRIES.has(country)) return [];
  const out: RawOffer[] = [];
  for (let page = 1; page <= 2; page++) {
    const url = `https://api.adzuna.com/v1/api/jobs/${country}/search/${page}?${new URLSearchParams({
      app_id: k.appId,
      app_key: k.appKey,
      results_per_page: "50",
      what_phrase: keyword,
      max_days_old: String(days),
      sort_by: "date",
      "content-type": "application/json",
    })}`;
    const res = await fetch(url, { headers: { Accept: "application/json" } });
    if (res.status === 429) throw new Error("Adzuna : quota d'appels atteint pour aujourd'hui");
    if (res.status === 401 || res.status === 403) throw new Error("Adzuna : identifiants refusés");
    if (!res.ok) throw new Error(`Adzuna ${res.status}`);
    const json = (await res.json()) as { results?: AzOffer[]; count?: number };
    const results = json.results ?? [];
    for (const o of results) {
      const company = o.company?.display_name?.trim();
      if (!company) continue;
      out.push({
        source: "adzuna",
        externalId: String(o.id),
        title: strip(o.title),
        description: strip(o.description ?? ""),
        url: o.redirect_url ?? null,
        location: o.location?.display_name ?? null,
        country,
        companyName: company,
        companyWebsite: null,
        naf: null,
        industryLabel: null,
        sizeLabel: null,
        contract: o.contract_type ?? null,
        publishedAt: o.created ?? null,
        contactName: null,
        contactEmail: null,
        contactPhone: null,
      });
    }
    if (results.length < 50) break;
  }
  return out;
}

// ───────────── Jooble (France, Belgique, Suisse, Luxembourg) ─────────────
// Agrégateur (StepStone, Michael Page, Ouest-France Emploi…). Clé gratuite par pays,
// demandée sur {pays}.jooble.org/api/about ; 100 requêtes par jour et par clé.

export const JOOBLE_COUNTRIES = {
  fr: { label: "France", host: "fr.jooble.org" },
  be: { label: "Belgique", host: "be.jooble.org" },
  ch: { label: "Suisse", host: "ch.jooble.org" },
} as const;
export type JoobleCountry = keyof typeof JOOBLE_COUNTRIES;
export type JoobleKeys = Partial<Record<JoobleCountry, string>>;
export type JoobleUsage = Partial<Record<JoobleCountry, { day: string; count: number }>>;
export const JOOBLE_DAILY_LIMIT = 100;

export const isJoobleCountry = (c: string): c is JoobleCountry => Object.prototype.hasOwnProperty.call(JOOBLE_COUNTRIES, c);

/** Pays sans site Jooble : interrogés avec la clé d'un autre pays, en forçant la localisation (testé : ~186 offres « commercial » à Luxembourg via fr.jooble.org). */
export const JOOBLE_VIA: Record<string, { via: JoobleCountry; location: string }> = { lu: { via: "fr", location: "Luxembourg" } };

/** Pour un pays de liste (be, fr, ch, lu…), la clé à utiliser et la localisation à forcer. */
export function resolveJoobleTarget(country: string, keys: JoobleKeys): { keyCountry: JoobleCountry; apiKey: string; location?: string } | null {
  if (isJoobleCountry(country)) return keys[country] ? { keyCountry: country, apiKey: keys[country]! } : null;
  const v = JOOBLE_VIA[country];
  return v && keys[v.via] ? { keyCountry: v.via, apiKey: keys[v.via]!, location: v.location } : null;
}

/** Clés stockées dans integrations.access_token (JSON par pays). */
export function parseJoobleKeys(accessToken: string | null): JoobleKeys {
  if (!accessToken) return {};
  try {
    const parsed = JSON.parse(accessToken) as Record<string, unknown>;
    const out: JoobleKeys = {};
    for (const [c, k] of Object.entries(parsed ?? {})) if (isJoobleCountry(c) && typeof k === "string" && k) out[c] = k;
    return out;
  } catch {
    return {};
  }
}

const today = () => new Date().toISOString().slice(0, 10);
/** Requêtes Jooble utilisées aujourd'hui pour ce pays. */
export const joobleUsedToday = (usage: JoobleUsage, c: JoobleCountry) => (usage[c]?.day === today() ? usage[c]!.count : 0);
export function bumpJoobleUsage(usage: JoobleUsage, c: JoobleCountry, n = 1): JoobleUsage {
  return { ...usage, [c]: { day: today(), count: joobleUsedToday(usage, c) + n } };
}

interface JoobleJob {
  id: number | string;
  title: string;
  company?: string | null;
  location?: string;
  snippet?: string;
  type?: string;
  link?: string;
  updated?: string;
}

/** Une requête Jooble (consomme 1 du quota de la clé). */
export async function joobleRequest(country: JoobleCountry, apiKey: string, body: Record<string, string>) {
  const host = JOOBLE_COUNTRIES[country].host;
  const res = await fetch(`https://${host}/api/${encodeURIComponent(apiKey)}`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(body),
    cache: "no-store",
  });
  if (res.status === 403 || res.status === 401) throw new Error(`Jooble ${country.toUpperCase()} : clé refusée (elle doit avoir été demandée sur ${host}/api/about)`);
  if (res.status === 429) throw new Error(`Jooble ${country.toUpperCase()} : quota d'appels atteint pour aujourd'hui`);
  if (!res.ok) throw new Error(`Jooble ${country.toUpperCase()} ${res.status}`);
  const json = (await res.json().catch(() => null)) as { totalCount?: number; jobs?: JoobleJob[] } | null;
  if (!json || !Array.isArray(json.jobs)) throw new Error(`Jooble ${country.toUpperCase()} : réponse illisible`);
  return { totalCount: Number(json.totalCount ?? 0), jobs: json.jobs };
}

/**
 * Offres publiées depuis `days` jours pour ce mot-clé (une seule requête de 50 résultats).
 * `country` est le pays de la liste (gardé sur l'offre) ; la clé et la localisation viennent de resolveJoobleTarget.
 */
export async function searchJooble(
  target: { keyCountry: JoobleCountry; apiKey: string; location?: string },
  country: string,
  keyword: string,
  days: number,
): Promise<RawOffer[]> {
  const since = new Date(Date.now() - days * 86_400_000).toISOString().slice(0, 10);
  const body: Record<string, string> = { keywords: keyword, ResultOnPage: "50", datecreatedfrom: since };
  if (target.location) body.location = target.location;
  const { jobs } = await joobleRequest(target.keyCountry, target.apiKey, body);
  const out: RawOffer[] = [];
  for (const j of jobs) {
    const company = j.company?.trim();
    if (!company) continue; // sans entreprise, inutile pour la prospection
    out.push({
      source: "jooble",
      externalId: String(j.id),
      title: strip(j.title ?? ""),
      description: strip(j.snippet ?? ""),
      url: j.link ?? null,
      location: j.location || null,
      country,
      companyName: company,
      companyWebsite: null,
      naf: null,
      industryLabel: null,
      sizeLabel: null,
      contract: j.type || null,
      publishedAt: j.updated ? new Date(j.updated).toISOString() : null,
      contactName: null,
      contactEmail: null,
      contactPhone: null,
    });
  }
  return out;
}

export const throttle = sleep;

/** État Jooble pour les réglages : pays connectés et requêtes utilisées aujourd'hui (jamais les clés). */
export async function getJoobleStatus(workspaceId: string): Promise<{ country: JoobleCountry; used: number }[]> {
  const { data } = await supabaseAdmin().from("integrations").select("access_token,config").eq("workspace_id", workspaceId).eq("provider", "jooble").maybeSingle();
  const usage = ((data?.config as { usage?: JoobleUsage } | null)?.usage ?? {}) as JoobleUsage;
  return (Object.keys(parseJoobleKeys(data?.access_token ?? null)) as JoobleCountry[]).map((country) => ({ country, used: joobleUsedToday(usage, country) }));
}
