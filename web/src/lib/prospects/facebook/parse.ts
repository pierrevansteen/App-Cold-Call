// Prospects - Facebook : fonctions pures (lecture des résultats Apify, choix du site, de la page LinkedIn,
// de l'adresse e-mail). Sans dépendance serveur, testées dans tests/facebook.test.ts.

/** Commentaire d'un post, tel qu'on le garde avant le tri. */
export interface FbComment {
  author: string;
  authorUrl: string | null;
  text: string;
}

const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : null);

/**
 * Adresse d'un post Facebook acceptée : facebook.com (www, m, web) ou fb.watch, en https.
 * Les liens de partage (/share/…) sont acceptés : Apify suit la redirection.
 */
export function normalizePostUrl(raw: string): string | null {
  let u: URL;
  try {
    u = new URL(raw.trim());
  } catch {
    return null;
  }
  const host = u.hostname.toLowerCase();
  if (u.protocol !== "https:" && u.protocol !== "http:") return null;
  if (!/(^|\.)facebook\.com$|^fb\.watch$/.test(host)) return null;
  if (u.pathname === "/" || u.pathname === "") return null;
  // Paramètres de suivi inutiles (mibextid, __cft__…), on garde ceux qui identifient un post (story_fbid, id, v, fbid)
  const keep = new URLSearchParams();
  for (const k of ["story_fbid", "id", "v", "fbid"]) {
    const val = u.searchParams.get(k);
    if (val) keep.set(k, val);
  }
  return `https://${host === "fb.watch" ? host : "www.facebook.com"}${u.pathname}${keep.size ? `?${keep}` : ""}`;
}

/** Résultats du scraper de commentaires Apify → commentaires dédoublonnés par auteur (texte réuni). */
export function parseCommentItems(items: unknown[]): { comments: FbComment[]; postTitle: string | null } {
  const byAuthor = new Map<string, FbComment>();
  let postTitle: string | null = null;
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    postTitle ??= str(r.postTitle);
    const author = str(r.profileName) ?? str((r.author as Record<string, unknown> | undefined)?.name);
    const text = str(r.text) ?? "";
    if (!author || (!text && !str(r.profileUrl))) continue;
    const url = str(r.profileUrl);
    const key = author.toLowerCase();
    const prev = byAuthor.get(key);
    if (prev) {
      if (text && !prev.text.includes(text)) prev.text = `${prev.text}\n${text}`.slice(0, 1500);
    } else {
      byAuthor.set(key, { author: author.slice(0, 160), authorUrl: url, text: text.slice(0, 1500) });
    }
  }
  return { comments: [...byAuthor.values()], postTitle: postTitle?.slice(0, 500) ?? null };
}

/** Sites qui ne sont pas le site de l'entreprise (réseaux sociaux, annuaires, avis, presse…). */
const NOT_A_WEBSITE =
  /(^|\.)(facebook|fb|instagram|linkedin|youtube|tiktok|twitter|x|pinterest|threads|google|goo|wikipedia|wikimedia|pagesjaunes|pagesdor|goldenpages|infobel|companyweb|trends\.knack|societe|pappers|verif|kompass|cylex|yelp|tripadvisor|trustpilot|indeed|glassdoor|jobat|stepstone|mappy|waze|apple|booking|airbnb|immoweb|leboncoin|2ememain|amazon|ebay|reddit|medium|wix|wordpress|blogspot|gstatic|bing|yahoo)\.[a-z.]{2,8}$/i;

/** Mots d'un nom d'entreprise, sans accents ni mots vides, pour vérifier qu'un résultat parle bien d'elle. */
export function nameTokens(name: string): string[] {
  const stop = new Set(["les", "des", "and", "the", "sprl", "srl", "sarl", "sas", "bvba", "asbl", "scs", "snc", "cabinet", "agence", "societe", "group", "groupe", "pour", "chez"]);
  return name
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()
    .split(/[^a-z0-9]+/)
    .filter((t) => t.length >= 3 && !stop.has(t));
}

const flat = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase().replace(/[^a-z0-9]/g, "");

export interface SearchResult {
  url: string;
  title: string;
}

/** Résultats de la recherche Google Apify → résultats par requête. */
export function parseSearchItems(items: unknown[]): Map<string, SearchResult[]> {
  const out = new Map<string, SearchResult[]>();
  for (const raw of items) {
    if (!raw || typeof raw !== "object") continue;
    const r = raw as Record<string, unknown>;
    const term = str((r.searchQuery as Record<string, unknown> | undefined)?.term);
    if (!term) continue;
    const results = Array.isArray(r.organicResults) ? r.organicResults : [];
    const list = out.get(term) ?? [];
    for (const o of results) {
      const url = str((o as Record<string, unknown>)?.url);
      if (url) list.push({ url, title: str((o as Record<string, unknown>).title) ?? "" });
    }
    out.set(term, list);
  }
  return out;
}

/**
 * Site officiel parmi les résultats : premier résultat hors réseaux sociaux et annuaires, dont le domaine ou le titre
 * contient au moins un mot du nom de l'entreprise. Aucun site plutôt qu'un mauvais site.
 */
export function pickWebsite(results: SearchResult[], businessName: string): string | null {
  const tokens = nameTokens(businessName);
  if (!tokens.length) return null;
  for (const r of results) {
    let u: URL;
    try {
      u = new URL(r.url);
    } catch {
      continue;
    }
    const host = u.hostname.toLowerCase().replace(/^www\./, "");
    if (NOT_A_WEBSITE.test(host)) continue;
    const hay = flat(host) + " " + flat(r.title);
    if (tokens.some((t) => hay.includes(t))) return `${u.protocol}//${u.hostname}`;
  }
  return null;
}

/** Page LinkedIn de l'entreprise (linkedin.com/company/…) dont l'adresse ou le titre contient un mot du nom. */
export function pickLinkedin(results: SearchResult[], businessName: string): string | null {
  const tokens = nameTokens(businessName);
  for (const r of results) {
    const m = r.url.match(/^https?:\/\/([a-z]{2,3}\.)?(www\.)?linkedin\.com\/company\/([^/?#]+)/i);
    if (!m) continue;
    const hay = flat(m[3]) + " " + flat(r.title);
    if (!tokens.length || tokens.some((t) => hay.includes(t))) return `https://www.linkedin.com/company/${m[3]}/`;
  }
  return null;
}

/**
 * En Belgique, un e-mail de prospection sans consentement n'est admis que vers l'adresse impersonnelle d'une entreprise
 * (info@, contact@…). Une adresse nominative (prenom.nom@) n'est jamais gardée.
 */
export function isGenericEmail(email: string | null | undefined): boolean {
  if (!email) return false;
  const local = email.toLowerCase().split("@")[0] ?? "";
  return /^(info|infos|contact|hello|bonjour|accueil|office|admin|administration|secretariat|bureau|sales|vente|ventes|commercial|commerce|team|equipe|general|mail|reception|service|services|support|agence|cabinet|direction|management|welcome|hallo)([._-]?[a-z]{2})?$/.test(local);
}

/** Requêtes Google d'une entreprise : site officiel, puis page LinkedIn. */
export function searchQueries(lead: { business_name: string; city: string | null; activity: string | null }) {
  const name = `"${lead.business_name.replace(/"/g, "")}"`;
  return {
    site: [name, lead.city ?? lead.activity ?? ""].join(" ").trim(),
    linkedin: `${name} site:linkedin.com/company`,
  };
}
