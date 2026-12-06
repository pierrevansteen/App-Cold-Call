// Connecteurs Maps : libellés, plafonds des offres gratuites et ordre par défaut.
// Sans dépendance serveur : utilisé aussi par les écrans de réglages.

export type DiscoveryProvider = "google_places" | "serpapi" | "brightdata" | "gmapsextractor" | "octoparse";
export type ConnectorId = Exclude<DiscoveryProvider, "google_places"> | "crawlbrulee";

export interface ConnectorDef {
  label: string;
  /** Plafond mensuel de l'offre gratuite, dans l'unité du service (avec une petite marge). */
  monthly: number;
  unit: string;
  site: string;
  keyHelp: string;
  /** Découverte d'établissements (sinon : outil d'enrichissement). */
  discovery: boolean;
}

export const CONNECTORS: Record<ConnectorId, ConnectorDef> = {
  serpapi: {
    label: "SerpApi",
    monthly: 240,
    unit: "recherches",
    site: "https://serpapi.com/manage-api-key",
    keyHelp: "Offre gratuite : 250 recherches par mois (20 établissements chacune). Clé « Private API Key » dans votre compte SerpApi.",
    discovery: true,
  },
  brightdata: {
    label: "Bright Data",
    monthly: 4900,
    unit: "établissements",
    site: "https://brightdata.com/cp/setting/users",
    keyHelp: "Offre gratuite : 5 000 crédits par mois (1 par établissement, scraper « Google Maps full information »). Clé API dans Paramètres du compte › Utilisateurs et clés API.",
    discovery: true,
  },
  gmapsextractor: {
    label: "GMaps Extractor",
    monthly: 20,
    unit: "requêtes",
    site: "https://gmapsextractor.com/",
    keyHelp: "Offre API gratuite : 20 requêtes par mois (20 établissements chacune, e-mails compris). Jeton API dans votre compte GMaps Extractor (onglet API).",
    discovery: true,
  },
  octoparse: {
    label: "Octoparse",
    monthly: 1900,
    unit: "lignes",
    site: "https://www.octoparse.com/console/open-platform/api-keys",
    keyHelp: "Offre gratuite : 2 000 lignes par mois par API (100 par tâche), modèle cloud « Google Maps Scraper ». Clé API (op_sk_…) dans Compte › Open Platform › API keys.",
    discovery: true,
  },
  crawlbrulee: {
    label: "Crawl Brulee",
    monthly: 720,
    unit: "crédits",
    site: "https://crawlbrulee.com/",
    keyHelp: "Offre gratuite : 750 crédits par mois. Ne trouve pas d'établissements : lit le site web d'un établissement quand la lecture directe est bloquée, pour y trouver téléphone et e-mail.",
    discovery: false,
  },
};

export const DISCOVERY_LABEL: Record<DiscoveryProvider, string> = {
  google_places: "Google Places",
  serpapi: "SerpApi",
  brightdata: "Bright Data",
  gmapsextractor: "GMaps Extractor",
  octoparse: "Octoparse",
};
export const DISCOVERY_PROVIDERS = Object.keys(DISCOVERY_LABEL) as DiscoveryProvider[];
export const DEFAULT_ORDER: DiscoveryProvider[] = ["google_places", "brightdata", "serpapi", "gmapsextractor", "octoparse"];
export const isDiscoveryProvider = (p: string): p is DiscoveryProvider => p in DISCOVERY_LABEL;


/**
 * Reste utilisable aujourd'hui : le reste du mois (au début de la journée) divisé par les jours restants,
 * moins ce qui a déjà été utilisé aujourd'hui. Jamais plus que le reste du mois.
 */
export function dailyAllowance(monthly: number, usedMonth: number, usedToday: number, daysLeft: number) {
  const remainingMonth = Math.max(0, monthly - usedMonth);
  const atDayStart = Math.max(0, monthly - (usedMonth - usedToday));
  return Math.max(0, Math.min(remainingMonth, Math.ceil(atDayStart / Math.max(1, daysLeft)) - usedToday));
}

/** Message d'erreur d'un service signifiant « quota / crédits épuisés » (et non une panne). */
export const isQuotaMessage = (m: string) => /\b(402|429)\b|quota|rate.?limit|credits?\b|run out|ran out|insufficient|exceeded|RESOURCE_EXHAUSTED|limit reached/i.test(m);

/** Source d'une liste : OpenStreetMap ou un connecteur de découverte. */
export type SourceKey = "osm" | DiscoveryProvider;
export const SOURCE_LABEL: Record<SourceKey, string> = { osm: "OpenStreetMap", ...DISCOVERY_LABEL };
export const ALL_SOURCES: SourceKey[] = ["osm", ...DEFAULT_ORDER];
export const isSourceKey = (p: string): p is SourceKey => p === "osm" || isDiscoveryProvider(p);
