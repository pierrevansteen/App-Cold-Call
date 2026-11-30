/**
 * Profils de poste que les collaborateurs IA de FLUGIA peuvent prendre en charge (voir flugia.com).
 * Une entreprise qui recrute sur l'un de ces postes est un prospect : FLUGIA peut l'aider plus vite et moins cher.
 * Intitulés par langue : fr (France, Belgique, Suisse, Luxembourg), nl (Belgique), de (Suisse, Luxembourg), en (partout).
 */
export type Lang = "fr" | "nl" | "en" | "de";

export interface FlugiaRole {
  key: string;
  label: string;
  manager: string;
  keywords: Record<Lang, string[]>;
}

export const FLUGIA_ROLES: FlugiaRole[] = [
  {
    key: "marketing",
    label: "Marketing & contenu",
    manager: "David, Manager Marketing IA",
    keywords: {
      fr: ["community manager", "chargé de communication", "chargée de communication", "rédacteur web", "content manager", "chargé de marketing digital", "assistant marketing", "consultant SEO", "social media manager"],
      nl: ["marketing medewerker", "communicatiemedewerker", "content marketeer", "social media manager", "SEO specialist"],
      en: ["community manager", "content manager", "social media manager", "marketing assistant", "SEO specialist", "content writer"],
      de: ["Marketing Assistent", "Social Media Manager", "Content Manager", "Kommunikationsfachmann"],
    },
  },
  {
    key: "service_client",
    label: "Service client & accueil",
    manager: "Emily, Manager Service Client IA",
    keywords: {
      fr: ["chargé de clientèle", "conseiller client", "téléconseiller", "réceptionniste", "standardiste", "hôte d'accueil", "hôtesse d'accueil", "service client", "agent d'accueil"],
      nl: ["klantenservice medewerker", "receptionist", "onthaalmedewerker", "telefonist", "callcenter medewerker"],
      en: ["customer service", "customer support", "receptionist", "call center agent", "customer care"],
      de: ["Kundendienst", "Kundenberater", "Rezeptionist", "Telefonist"],
    },
  },
  {
    key: "commercial",
    label: "Prospection & commercial",
    manager: "John, Manager Commercial IA",
    keywords: {
      fr: ["business developer", "commercial sédentaire", "assistant commercial", "assistante commerciale", "chargé d'affaires", "SDR", "téléprospecteur", "chargé d'appels d'offres", "responsable appels d'offres"],
      nl: ["business developer", "binnendienst medewerker", "commercieel assistent", "inside sales", "accountmanager"],
      en: ["business developer", "sales development representative", "inside sales", "lead generation", "bid manager", "sales assistant"],
      de: ["Innendienst", "Vertriebsassistent", "Business Developer", "Akquisiteur"],
    },
  },
  {
    key: "rh",
    label: "Recrutement & RH",
    manager: "Sarah, Manager RH IA",
    keywords: {
      fr: ["chargé de recrutement", "chargée de recrutement", "assistant RH", "assistante RH", "talent acquisition", "gestionnaire RH"],
      nl: ["recruiter", "HR medewerker", "HR assistent", "talent acquisition"],
      en: ["recruiter", "talent acquisition", "HR assistant", "HR officer"],
      de: ["Recruiter", "HR Assistent", "Personalassistent"],
    },
  },
  {
    key: "finance",
    label: "Finance & recouvrement",
    manager: "Caroline, Manager Finance IA",
    keywords: {
      fr: ["comptable", "assistant comptable", "contrôleur de gestion", "credit manager", "gestionnaire recouvrement", "chargé de recouvrement", "aide-comptable"],
      nl: ["boekhouder", "accountant", "credit controller", "debiteurenbeheerder", "controller"],
      en: ["accountant", "credit controller", "financial controller", "accounts receivable", "bookkeeper"],
      de: ["Buchhalter", "Controller", "Debitorenbuchhalter", "Kreditmanager"],
    },
  },
  {
    key: "juridique",
    label: "Juridique",
    manager: "Camille, Manager Juridique IA",
    keywords: {
      fr: ["juriste", "assistant juridique", "assistante juridique", "juriste d'entreprise"],
      nl: ["jurist", "juridisch medewerker", "bedrijfsjurist"],
      en: ["legal counsel", "legal assistant", "paralegal"],
      de: ["Jurist", "Rechtsassistent"],
    },
  },
  {
    key: "assistant",
    label: "Assistanat & veille",
    manager: "Sofia, Manager Assistant IA",
    keywords: {
      fr: ["assistant de direction", "assistante de direction", "office manager", "secrétaire", "assistant administratif", "assistante administrative", "chargé de veille"],
      nl: ["directieassistent", "office manager", "administratief medewerker", "secretaresse", "management assistant"],
      en: ["executive assistant", "office manager", "administrative assistant", "personal assistant"],
      de: ["Direktionsassistent", "Office Manager", "Sachbearbeiter", "Sekretär"],
    },
  },
];

export const ROLE_BY_KEY = Object.fromEntries(FLUGIA_ROLES.map((r) => [r.key, r]));

/** Langues des offres publiées dans chaque pays. */
export const COUNTRY_LANGS: Record<string, Lang[]> = {
  fr: ["fr", "en"],
  be: ["fr", "nl", "en"],
  ch: ["fr", "de", "en"],
  lu: ["fr", "de", "en"],
};

/** Mots non significatifs ignorés dans la comparaison d'intitulés. */
const STOP = new Set(["de", "du", "des", "la", "le", "les", "d", "l", "et", "en", "a", "au", "of", "the", "and", "h", "f", "x", "m", "w"]);

export function norm(s: string) {
  return s
    .toLowerCase()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .replace(/[^a-z0-9]+/g, " ")
    .trim();
}

export const significantWords = (s: string) => norm(s).split(" ").filter((w) => w.length > 1 && !STOP.has(w));

/** L'intitulé contient-il tous les mots significatifs du mot-clé ? (évite les offres qui ne le citent que dans la description) */
export function titleMatches(title: string, keyword: string) {
  const t = new Set(significantWords(title));
  const words = significantWords(keyword);
  // tolère le féminin / pluriel : « chargée » ↔ « charge », « comptables » ↔ « comptable »
  const stem = (w: string) => w.replace(/(ee|es|e|s)$/, "");
  const tStems = new Set([...t].map(stem));
  return words.length > 0 && words.every((w) => t.has(w) || tStems.has(stem(w)));
}

/** Profils FLUGIA correspondant à un intitulé de poste (toutes langues confondues). */
export function rolesForTitle(title: string): string[] {
  return FLUGIA_ROLES.filter((r) => Object.values(r.keywords).some((ks) => ks.some((k) => titleMatches(title, k)))).map((r) => r.key);
}

/** Mots-clés à interroger pour une liste suivie et un pays. */
export function keywordsFor(roles: string[], custom: string[], country: string): string[] {
  const langs = COUNTRY_LANGS[country] ?? ["fr", "en"];
  const out = new Set<string>();
  for (const key of roles) for (const l of langs) for (const k of ROLE_BY_KEY[key]?.keywords[l] ?? []) out.add(k);
  for (const k of custom) if (k.trim()) out.add(k.trim());
  return [...out];
}
