import "server-only";
// Connecteurs de découverte « Prospects - Maps » : établissements Google Maps récupérés par des services tiers,
// chacun utilisé uniquement dans les limites de son offre gratuite (voir CONNECTORS[].monthly).
//
// - SerpApi        : synchrone, 1 recherche = 1 page de 20 établissements (250 recherches / mois).
// - GMaps Extractor: synchrone, 1 requête = 1 page de 20 établissements, e-mails compris (20 requêtes / mois).
// - Bright Data    : asynchrone (snapshot), 1 crédit par établissement (5 000 / mois).
// - Octoparse      : asynchrone (tâche cloud), 1 ligne par établissement (2 000 / mois, 100 par tâche).
// - Crawl Brulee   : pas une source Maps : lit les sites web qui bloquent la lecture directe (750 crédits / mois).
//
// Les identifiants de lieu renvoyés sont ceux de Google (ChIJ…) : un établissement trouvé par deux connecteurs
// n'est enregistré qu'une fois (colonne google_place_id).

import { normalizePhone } from "./osm";

import { type ConnectorId } from "./connectors-meta";
export * from "./connectors-meta";

/** Établissement renvoyé par un connecteur. */
export interface ConnectorPlace {
  place_id: string;
  name: string;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  postcode: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
}

/** Recherche à mener : « restaurant » à « Casablanca-Settat », Maroc. */
export interface Search {
  term: string;
  place: string;
  country: string; // code ISO (ma, be…)
  countryName: string;
  max: number; // nombre d'établissements souhaité (borne le coût)
}

const TIMEOUT = 45_000;
const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);
const num = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : typeof v === "string" && v.trim() && Number.isFinite(+v) ? +v : null);

async function http(url: string, init: RequestInit & { label: string }): Promise<unknown> {
  const res = await fetch(url, { ...init, signal: AbortSignal.timeout(TIMEOUT) });
  const text = await res.text();
  let body: unknown = text;
  try {
    body = JSON.parse(text);
  } catch {
    /* texte brut */
  }
  if (!res.ok) {
    const b = body as { error?: unknown; message?: unknown } | string;
    const detail = typeof b === "string" ? b.slice(0, 160) : String((b?.error as { message?: string })?.message ?? b?.error ?? b?.message ?? "").slice(0, 160);
    throw new Error(`${init.label} ${res.status}${detail ? ` : ${detail}` : ""}`);
  }
  return body;
}

/** « 12 Rue X, 20000 Casablanca, Maroc » → code postal et ville (au mieux). */
function splitAddress(address: string | null): { postcode: string | null; city: string | null } {
  if (!address) return { postcode: null, city: null };
  const parts = address.split(",").map((s) => s.trim()).filter(Boolean);
  for (let i = parts.length - 1; i >= 0; i--) {
    const m = parts[i].match(/^(\d{4,5})\s+(.+)$/) ?? parts[i].match(/^(.+?)\s+(\d{4,5})$/);
    if (m) return /^\d/.test(m[1]) ? { postcode: m[1], city: m[2] } : { postcode: m[2], city: m[1] };
  }
  return { postcode: null, city: parts.length >= 2 ? parts[parts.length - 2] : null };
}

type RawPlace = { [K in keyof ConnectorPlace]?: ConnectorPlace[K] | null } & { place_id: string | null; name: string | null };
function place(p: RawPlace): ConnectorPlace | null {
  if (!p.place_id || !p.name) return null;
  const a = splitAddress(p.address ?? null);
  const website = p.website ? (p.website.startsWith("http") ? p.website : `https://${p.website}`) : null;
  return {
    place_id: p.place_id,
    name: p.name,
    phone: p.phone ? normalizePhone(p.phone) ?? p.phone : null,
    email: p.email?.toLowerCase() ?? null,
    website,
    address: p.address ?? null,
    postcode: p.postcode ?? a.postcode,
    city: p.city ?? a.city,
    lat: p.lat ?? null,
    lon: p.lon ?? null,
  };
}

// ───────────── SerpApi (Google Maps API) ─────────────

/** Une page de résultats (20 établissements) = 1 recherche du quota. */
export async function serpapiPage(key: string, s: Search, page: number): Promise<{ places: ConnectorPlace[]; more: boolean }> {
  const q = new URLSearchParams({ engine: "google_maps", type: "search", q: `${s.term} ${s.place}, ${s.countryName}`, hl: "fr", gl: s.country, start: String(page * 20), api_key: key });
  const body = (await http(`https://serpapi.com/search.json?${q}`, { label: "SerpApi" })) as { local_results?: Record<string, unknown>[]; error?: string };
  if (body.error && !/hasn't returned any results/i.test(body.error)) throw new Error(`SerpApi : ${body.error}`);
  const rows = body.local_results ?? [];
  const places = rows
    .map((r) => {
      const gps = r.gps_coordinates as { latitude?: number; longitude?: number } | undefined;
      return place({ place_id: str(r.place_id), name: str(r.title), phone: str(r.phone), website: str(r.website), address: str(r.address), lat: gps?.latitude ?? null, lon: gps?.longitude ?? null });
    })
    .filter((p): p is ConnectorPlace => !!p);
  return { places, more: rows.length >= 20 };
}

/** Recherches restantes ce mois-ci selon SerpApi (gratuit, ne consomme pas de recherche). */
export async function serpapiAccount(key: string) {
  const a = (await http(`https://serpapi.com/account.json?api_key=${encodeURIComponent(key)}`, { label: "SerpApi" })) as { plan_name?: string; searches_per_month?: number; plan_searches_left?: number; total_searches_left?: number };
  return { plan: a.plan_name ?? "?", perMonth: a.searches_per_month ?? 0, left: a.total_searches_left ?? a.plan_searches_left ?? 0 };
}

// ───────────── GMaps Extractor ─────────────

/** Une page (20 établissements, e-mails compris) = 1 requête du quota. */
export async function gmapsExtractorPage(key: string, s: Search, page: number): Promise<{ places: ConnectorPlace[]; more: boolean }> {
  const body = (await http("https://cloud.gmapsextractor.com/api/v2/search", {
    label: "GMaps Extractor",
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ q: `${s.term} ${s.place}, ${s.countryName}`, page: page + 1, hl: "fr", gl: s.country, extra: true }),
  })) as { data?: Record<string, unknown>[] };
  const rows = body.data ?? [];
  const places = rows
    .map((r) => {
      const emails = (r.emails ?? r.Emails) as unknown;
      const name = str(r.Name ?? r.name);
      const address = str(r.Fulladdress ?? r.full_address ?? r.Address);
      // Identifiant Google si présent ; sinon un identifiant stable nom + adresse (évite de perdre la requête payée)
      const id = str(r["Place Id"] ?? r.place_id ?? r["Place ID"] ?? r.Cid ?? r.cid ?? r.fid) ?? (name ? `gmx:${name}|${address ?? ""}`.toLowerCase().slice(0, 200) : null);
      return place({
        place_id: id,
        name,
        phone: str(r.Phone ?? r.phone),
        email: Array.isArray(emails) ? str(emails[0]) : str(emails),
        website: str(r.Website ?? r.website),
        address,
        lat: num(r.Latitude ?? r.latitude),
        lon: num(r.Longitude ?? r.longitude),
      });
    })
    .filter((p): p is ConnectorPlace => !!p);
  return { places, more: rows.length >= 20 };
}

/** Vérifie le jeton sans consommer de requête (une requête invalide est refusée avant d'être comptée). */
export async function testGmapsExtractor(key: string) {
  const res = await fetch("https://cloud.gmapsextractor.com/api/v2/search", {
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({}),
    signal: AbortSignal.timeout(TIMEOUT),
  });
  if (res.status === 401 || res.status === 403) throw new Error("jeton refusé");
}

// ───────────── Bright Data (Google Maps full information, asynchrone) ─────────────

const BD = "https://api.brightdata.com/datasets/v3";
const BD_DATASET = "gd_m8ebnr0q2qlklc02fz";

export async function brightdataTrigger(key: string, s: Search): Promise<string> {
  const body = (await http(`${BD}/trigger?dataset_id=${BD_DATASET}&type=discover_new&discover_by=location&include_errors=true`, {
    label: "Bright Data",
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ input: [{ country: s.country.toUpperCase(), keyword: `${s.term} ${s.place}` }], limit_per_input: s.max }),
  })) as { snapshot_id?: string };
  if (!body.snapshot_id) throw new Error("Bright Data : pas d'identifiant de collecte");
  return body.snapshot_id;
}

/** null tant que la collecte tourne ; sinon les établissements (liste vide si rien trouvé). */
export async function brightdataCollect(key: string, id: string): Promise<ConnectorPlace[] | null> {
  const p = (await http(`${BD}/progress/${id}`, { label: "Bright Data", headers: { Authorization: `Bearer ${key}` } })) as { status?: string };
  if (p.status === "failed") throw new Error("Bright Data : collecte en échec");
  if (p.status !== "ready") return null;
  const rows = (await http(`${BD}/snapshot/${id}?format=json`, { label: "Bright Data", headers: { Authorization: `Bearer ${key}` } })) as Record<string, unknown>[] | { status?: string };
  if (!Array.isArray(rows)) return null; // instantané encore en préparation
  return rows
    .filter((r) => !r.error && !r.permanently_closed)
    .map((r) => place({ place_id: str(r.place_id), name: str(r.name), phone: str(r.phone_number), website: str(r.open_website), address: str(r.address), lat: num(r.lat), lon: num(r.lon) }))
    .filter((x): x is ConnectorPlace => !!x);
}

export async function testBrightdata(key: string) {
  await http("https://api.brightdata.com/zone/get_active_zones", { label: "Bright Data", headers: { Authorization: `Bearer ${key}` } });
}

// ───────────── Octoparse (modèle cloud « Google Maps Scraper », asynchrone) ─────────────

const OP = "https://openapi.octoparse.com/api/agentTools";
export const OCTOPARSE_MAX_ROWS = 100; // plafond par tâche de l'offre gratuite

export async function octoparseTrigger(key: string, workspaceId: string, s: Search): Promise<string> {
  const rows = Math.min(s.max, OCTOPARSE_MAX_ROWS);
  const body = (await http(`${OP}/executeTask`, {
    label: "Octoparse",
    method: "POST",
    headers: { "x-api-key": key, "x-external-user-id": workspaceId, "Content-Type": "application/json" },
    body: JSON.stringify({
      templateName: "google-maps-advanced-scraper",
      taskName: `FLUGIA ${s.term} ${s.place}`.slice(0, 80),
      parameters: JSON.stringify({ search_Term: [s.term], location: `${s.place}, ${s.countryName}`, google_Maps_Language: "fr", number_of_places_to_extract: rows }),
      targetMaxRows: rows,
    }),
  })) as { data?: Record<string, unknown> } & Record<string, unknown>;
  const d = (body.data ?? body) as Record<string, unknown>;
  if (d.status && d.status !== "accepted") throw new Error(`Octoparse : tâche refusée (${String(d.status)}${d.recoverySuggestion ? ` · ${String(d.recoverySuggestion).slice(0, 120)}` : ""})`);
  const taskId = str(d.taskId);
  if (!taskId) throw new Error("Octoparse : pas d'identifiant de tâche");
  return taskId;
}

export async function octoparseCollect(key: string, taskId: string): Promise<ConnectorPlace[] | null> {
  const body = (await http(`${OP}/exportData?taskId=${encodeURIComponent(taskId)}&exportFileType=JSON&previewRows=1`, { label: "Octoparse", headers: { "x-api-key": key } })) as { data?: Record<string, unknown> } & Record<string, unknown>;
  const d = (body.data ?? body) as Record<string, unknown>;
  const status = String(d.status ?? "");
  if (status === "collecting" || status === "exporting") return null;
  if (status === "no_data") return [];
  if (status !== "exported") throw new Error(`Octoparse : export ${status || "inconnu"}${d.error ? ` (${String(d.error).slice(0, 120)})` : ""}`);
  const url = str(d.exportFileUrl);
  if (!url) return [];
  const res = await fetch(url, { signal: AbortSignal.timeout(TIMEOUT) });
  const rows = (await res.json().catch(() => [])) as Record<string, unknown>[] | { data?: Record<string, unknown>[] };
  const list = Array.isArray(rows) ? rows : rows.data ?? [];
  return list
    .map((r) => place({ place_id: str(r.Place_id), name: str(r.Title), phone: str(r.Phone), website: str(r.Website), address: str(r.Address), postcode: str(r.Postal_Code), city: str(r.City), lat: num(r.Latitude), lon: num(r.Longitude) }))
    .filter((x): x is ConnectorPlace => !!x);
}

export async function testOctoparse(key: string) {
  await http(`${OP}/searchTemplates?keyword=${encodeURIComponent("google maps")}&page=1&limit=1`, { label: "Octoparse", headers: { "x-api-key": key } });
}

// ───────────── Crawl Brulee (lecture de sites web) ─────────────

/** HTML d'une page via Crawl Brulee, et son coût réel en crédits (1 en HTTP, plus en navigateur). */
export async function crawlbruleeHtml(key: string, url: string, requireJs = false): Promise<{ html: string | null; credits: number }> {
  const body = (await http("https://api.crawlbrulee.com/api/scrape", {
    label: "Crawl Brulee",
    method: "POST",
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({ url, extract: ["raw_html"], require_js: requireJs, zero_data_retention: false }),
  })) as { raw_html?: string; cleaned_html?: string; response_meta?: { usage?: { total_credit_cost?: number } } };
  return { html: body.raw_html ?? body.cleaned_html ?? null, credits: body.response_meta?.usage?.total_credit_cost ?? (requireJs ? 3 : 1) };
}

export async function testCrawlbrulee(key: string) {
  const u = (await http("https://api.crawlbrulee.com/api/usage", { label: "Crawl Brulee", headers: { Authorization: `Bearer ${key}` } })) as { available_credits?: number; total_credits?: number };
  return u.available_credits ?? null;
}

export async function testConnector(id: ConnectorId, key: string): Promise<string> {
  switch (id) {
    case "serpapi": {
      const a = await serpapiAccount(key);
      return `Clé valide · offre ${a.plan} · ${a.left} recherches restantes ce mois-ci.`;
    }
    case "brightdata":
      await testBrightdata(key);
      return "Clé valide.";
    case "gmapsextractor":
      await testGmapsExtractor(key);
      return "Jeton accepté.";
    case "octoparse":
      await testOctoparse(key);
      return "Clé valide.";
    case "crawlbrulee": {
      const left = await testCrawlbrulee(key);
      return `Clé valide${left != null ? ` · ${left} crédits disponibles` : ""}.`;
    }
  }
}
