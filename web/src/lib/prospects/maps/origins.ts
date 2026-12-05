import { MAPS_COUNTRIES } from "./zones";

/** Source d'un établissement : trouvé automatiquement (scraping), ou ajouté à la main (« Ajouter un contact »). */
export type MapsOrigin = "scraping" | "autre";
export const MAPS_ORIGINS: { key: MapsOrigin; label: string }[] = [
  { key: "scraping", label: "Scraping" },
  { key: "autre", label: "Autre prospection" },
];
export const isMapsOrigin = (o: string): o is MapsOrigin => o === "scraping" || o === "autre";
export const MAPS_ORIGIN_LABEL: Record<MapsOrigin, string> = { scraping: "Scraping", autre: "Autre prospection" };

/**
 * Pays proposés à l'ajout manuel d'un contact : ceux des listes Maps, plus le Maroc
 * (pas encore de recherche automatique, faute de découpage en régions).
 */
export const CONTACT_COUNTRIES: { key: string; label: string }[] = [
  ...Object.entries(MAPS_COUNTRIES).map(([key, c]) => ({ key, label: c.label })),
  { key: "ma", label: "Maroc" },
];
export const isContactCountry = (c: string) => CONTACT_COUNTRIES.some((x) => x.key === c);
