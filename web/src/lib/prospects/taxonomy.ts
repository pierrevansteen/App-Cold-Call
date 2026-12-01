/** Référentiels de la prospection : secteurs, tailles, langues, pays, statuts, types d'action. */

export const INDUSTRIES = [
  { key: "agri", label: "Agriculture & agroalimentaire", naf: [[1, 3]] },
  { key: "industrie", label: "Industrie & production", naf: [[5, 33]] },
  { key: "energie", label: "Énergie & environnement", naf: [[35, 39]] },
  { key: "construction", label: "Construction", naf: [[41, 43]] },
  { key: "commerce", label: "Commerce & distribution", naf: [[45, 47]] },
  { key: "transport", label: "Transport & logistique", naf: [[49, 53]] },
  { key: "horeca", label: "Hôtellerie & restauration", naf: [[55, 56]] },
  { key: "tech", label: "Tech, médias & télécoms", naf: [[58, 63]] },
  { key: "finance", label: "Banque & assurance", naf: [[64, 66]] },
  { key: "immobilier", label: "Immobilier", naf: [[68, 68]] },
  { key: "conseil", label: "Conseil & services B2B", naf: [[69, 75]] },
  { key: "services", label: "Services administratifs & support", naf: [[77, 82]] },
  { key: "public", label: "Secteur public", naf: [[84, 84]] },
  { key: "education", label: "Enseignement & formation", naf: [[85, 85]] },
  { key: "sante", label: "Santé & social", naf: [[86, 88]] },
  { key: "loisirs", label: "Culture, sport & loisirs", naf: [[90, 93]] },
  { key: "autres", label: "Associations & services aux personnes", naf: [[94, 99]] },
] as const;
export type IndustryKey = (typeof INDUSTRIES)[number]["key"];
export const INDUSTRY_LABEL: Record<string, string> = Object.fromEntries(INDUSTRIES.map((i) => [i.key, i.label]));

/** Secteur à partir d'un code NAF (« 62.01Z », « 62 »…). */
export function industryFromNaf(code: string | null | undefined): IndustryKey | null {
  const n = Number(String(code ?? "").slice(0, 2));
  if (!n) return null;
  return INDUSTRIES.find((i) => i.naf.some(([a, b]) => n >= a && n <= b))?.key ?? null;
}

export const SIZES = [
  { key: "0-9", label: "TPE · 0 à 9", min: 0, max: 9 },
  { key: "10-49", label: "Petite · 10 à 49", min: 10, max: 49 },
  { key: "50-249", label: "Moyenne · 50 à 249", min: 50, max: 249 },
  { key: "250-999", label: "ETI · 250 à 999", min: 250, max: 999 },
  { key: "1000+", label: "Grande · 1000 et plus", min: 1000, max: Infinity },
] as const;
export const SIZE_LABEL: Record<string, string> = Object.fromEntries(SIZES.map((s) => [s.key, s.label]));

export function sizeFromCount(n: number | null | undefined): string | null {
  if (n == null || Number.isNaN(n)) return null;
  return SIZES.find((s) => n >= s.min && n <= s.max)?.key ?? null;
}

/** Tranche France Travail (« 10 à 19 salariés », « 0 salarié », « 10 000 salariés et plus »). */
export function sizeFromTranche(label: string | null | undefined): string | null {
  const m = String(label ?? "").replace(/(\d)\s+(\d)/g, "$1$2").match(/\d+/);
  return m ? sizeFromCount(Number(m[0])) : null;
}

export const LANGUAGES = [
  { key: "fr", label: "Français" },
  { key: "nl", label: "Néerlandais" },
  { key: "en", label: "Anglais" },
  { key: "de", label: "Allemand" },
] as const;
export const LANGUAGE_LABEL: Record<string, string> = Object.fromEntries(LANGUAGES.map((l) => [l.key, l.label]));

export const COUNTRIES = [
  { key: "be", label: "Belgique", sources: "Adzuna + Jooble" },
  { key: "fr", label: "France", sources: "France Travail + Adzuna + Jooble" },
  { key: "ch", label: "Suisse", sources: "Adzuna + Jooble" },
  { key: "lu", label: "Luxembourg", sources: "Jooble (clé France)" },
] as const;
export const COUNTRY_LABEL: Record<string, string> = Object.fromEntries(COUNTRIES.map((c) => [c.key, c.label]));

export const STATUSES = [
  { key: "new", label: "Nouveau", tone: "bg-soft text-cta" },
  { key: "todo", label: "À contacter", tone: "bg-warn-bg text-warn" },
  { key: "contacted", label: "Contacté", tone: "bg-soft text-ink-2" },
  { key: "follow_up", label: "À relancer", tone: "bg-warn-bg text-warn" },
  { key: "in_progress", label: "En discussion", tone: "bg-soft text-deep" },
  { key: "meeting", label: "Démo", tone: "bg-good-bg text-good" },
  { key: "won", label: "Client", tone: "bg-good-bg text-good" },
  { key: "lost", label: "Perdu", tone: "bg-bad-bg text-bad" },
  { key: "ignored", label: "Écarté", tone: "bg-softer text-muted" },
] as const;
export type CompanyStatus = (typeof STATUSES)[number]["key"];
/** Saisie obligatoire selon le statut d'arrivée : « Démo » exige un signal d'achat, « Perdu » une objection. */
export const REQUIRED_FEEDBACK: Record<string, "signal" | "objection" | undefined> = { meeting: "signal", lost: "objection" };
export const STATUS_BY_KEY = Object.fromEntries(STATUSES.map((s) => [s.key, s])) as Record<string, (typeof STATUSES)[number]>;

export const ACTIVITY_KINDS = [
  { key: "call", label: "Appel téléphonique", short: "Appel" },
  { key: "email", label: "Email envoyé", short: "Email" },
  { key: "whatsapp", label: "Message WhatsApp", short: "WhatsApp" },
  { key: "linkedin", label: "Message LinkedIn", short: "LinkedIn" },
  { key: "meeting", label: "Rendez-vous", short: "RDV" },
  { key: "note", label: "Note", short: "Note" },
] as const;
export type ActivityKind = (typeof ACTIVITY_KINDS)[number]["key"];
export const ACTIVITY_LABEL: Record<string, string> = Object.fromEntries(ACTIVITY_KINDS.map((a) => [a.key, a.label]));

/** Cabinets de recrutement / intérim : ils recrutent pour d'autres, ce ne sont pas des prospects. */
const AGENCY = /\b(interim|int[ée]rim|randstad|adecco|manpower|start ?people|tempo[- ]?team|synergie|proman|crit|actiris|forem|vdab|hays|michael page|page personnel|robert half|walters|accent jobs|daoust|t-interim|staffing|recrutement|recruitment|rekrutering|uitzend\w*|search partners|headhunt\w*)\b/i;
export const looksLikeAgency = (name: string, naf?: string | null) => AGENCY.test(name) || String(naf ?? "").startsWith("78");

/** Langue d'une offre, d'après les mots les plus fréquents de chaque langue. */
const LANG_WORDS: Record<string, string[]> = {
  fr: ["le", "la", "les", "des", "et", "vous", "nous", "pour", "une", "est", "avec", "dans", "votre", "sur", "poste"],
  nl: ["de", "het", "een", "en", "van", "je", "jij", "wij", "voor", "met", "zijn", "onze", "jouw", "functie", "bent"],
  en: ["the", "and", "you", "we", "for", "with", "our", "your", "are", "will", "this", "role", "team", "to", "of"],
  de: ["der", "die", "das", "und", "sie", "wir", "mit", "für", "ihre", "eine", "ist", "zu", "auf", "stelle", "unser"],
};
export function detectLanguage(text: string): string | null {
  const words = text.toLowerCase().normalize("NFC").split(/[^a-zà-ÿäöüß]+/).filter(Boolean);
  if (words.length < 5) return null;
  let best: string | null = null;
  let bestScore = 0;
  for (const [lang, list] of Object.entries(LANG_WORDS)) {
    const set = new Set(list);
    const score = words.filter((w) => set.has(w)).length;
    if (score > bestScore) {
      best = lang;
      bestScore = score;
    }
  }
  return bestScore >= 2 ? best : null;
}

/** Site d'origine d'une offre d'emploi. */
export const SOURCE_LABEL: Record<string, string> = { france_travail: "France Travail", adzuna: "Adzuna", jooble: "Jooble" };
