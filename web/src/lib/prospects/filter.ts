/** Règles de correspondance offre ↔ liste suivie (sans dépendance serveur, testées dans tests/prospects.test.ts). */

export interface Watchlist {
  id: string;
  workspace_id: string;
  name: string;
  roles: string[];
  keywords: string[];
  countries: string[];
  languages: string[];
  industries: string[];
  sizes: string[];
  include_unknown: boolean;
  exclude_agencies: boolean;
  active: boolean;
  last_run_at: string | null;
  last_run_new: number | null;
  last_error: string | null;
}

export interface OfferFacts {
  country: string;
  language: string | null;
  industry: string | null;
  size: string | null;
  isAgency: boolean;
  roles: string[];
  keywordHit: boolean; // l'intitulé correspond à un mot-clé personnalisé de la liste
}

export function offerMatches(w: Watchlist, o: OfferFacts): boolean {
  if (!w.active) return false;
  if (w.exclude_agencies && o.isAgency) return false;
  if (w.countries.length && !w.countries.includes(o.country)) return false;
  const roleHit = o.roles.some((r) => w.roles.includes(r));
  if (!roleHit && !o.keywordHit) return false;
  const pass = (list: string[], value: string | null) => !list.length || (value ? list.includes(value) : w.include_unknown);
  return pass(w.languages, o.language) && pass(w.industries, o.industry) && pass(w.sizes, o.size);
}

/** Clé de dédoublonnage d'une entreprise (« ACME SA », « Acme s.a. » → « acme »). */
export function companyKey(name: string) {
  return name
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/\b([a-z])\.(?=[a-z]\b\.?)/g, "$1") // « s.a. » → « sa », « s.r.l. » → « srl »
    .replace(/\b([a-z]{2})\.(?=[a-z]\b)/g, "$1")
    .replace(/[^a-z0-9]+/g, " ")
    .replace(/\b(sa|sas|sasu|sarl|srl|sprl|bv|bvba|nv|gmbh|ag|sàrl|sarl|ltd|inc|group|groupe|france|belgium|belgique)\b/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}
