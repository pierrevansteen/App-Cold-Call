// Zones géographiques des listes « Prospects - Maps ».
// Les codes sont les codes ISO 3166-2 présents dans OpenStreetMap (tag "ISO3166-2"),
// vérifiés le 30/11/2026 : Overpass les retrouve directement, sans géocodage.

export type MapsCountry = "be" | "fr" | "ch" | "lu";

export interface Zone {
  code: string;
  label: string;
  children?: Zone[]; // départements pour les régions françaises
}

export const MAPS_COUNTRIES: Record<MapsCountry, { label: string; zoneLabel: string }> = {
  be: { label: "Belgique", zoneLabel: "Provinces" },
  fr: { label: "France", zoneLabel: "Régions et départements" },
  ch: { label: "Suisse", zoneLabel: "Cantons" },
  lu: { label: "Luxembourg", zoneLabel: "Cantons" },
};

const z = (code: string, label: string, children?: Zone[]): Zone => ({ code, label, children });

export const ZONES: Record<MapsCountry, Zone[]> = {
  be: [
    z("BE-BRU", "Bruxelles-Capitale"),
    z("BE-WBR", "Brabant wallon"),
    z("BE-WHT", "Hainaut"),
    z("BE-WLG", "Liège"),
    z("BE-WLX", "Luxembourg (province)"),
    z("BE-WNA", "Namur"),
    z("BE-VAN", "Anvers"),
    z("BE-VBR", "Brabant flamand"),
    z("BE-VLI", "Limbourg"),
    z("BE-VOV", "Flandre-Orientale"),
    z("BE-VWV", "Flandre-Occidentale"),
  ],
  fr: [
    z("FR-ARA", "Auvergne-Rhône-Alpes", [
      z("FR-01", "Ain"), z("FR-03", "Allier"), z("FR-07", "Ardèche"), z("FR-15", "Cantal"),
      z("FR-26", "Drôme"), z("FR-38", "Isère"), z("FR-42", "Loire"), z("FR-43", "Haute-Loire"),
      z("FR-63", "Puy-de-Dôme"), z("FR-69", "Rhône"), z("FR-69M", "Métropole de Lyon"),
      z("FR-73", "Savoie"), z("FR-74", "Haute-Savoie"),
    ]),
    z("FR-BFC", "Bourgogne-Franche-Comté", [
      z("FR-21", "Côte-d'Or"), z("FR-25", "Doubs"), z("FR-39", "Jura"), z("FR-58", "Nièvre"),
      z("FR-70", "Haute-Saône"), z("FR-71", "Saône-et-Loire"), z("FR-89", "Yonne"),
      z("FR-90", "Territoire de Belfort"),
    ]),
    z("FR-BRE", "Bretagne", [
      z("FR-22", "Côtes-d'Armor"), z("FR-29", "Finistère"), z("FR-35", "Ille-et-Vilaine"), z("FR-56", "Morbihan"),
    ]),
    z("FR-CVL", "Centre-Val de Loire", [
      z("FR-18", "Cher"), z("FR-28", "Eure-et-Loir"), z("FR-36", "Indre"), z("FR-37", "Indre-et-Loire"),
      z("FR-41", "Loir-et-Cher"), z("FR-45", "Loiret"),
    ]),
    z("FR-20R", "Corse", [z("FR-2A", "Corse-du-Sud"), z("FR-2B", "Haute-Corse")]),
    z("FR-GES", "Grand Est", [
      z("FR-08", "Ardennes"), z("FR-10", "Aube"), z("FR-51", "Marne"), z("FR-52", "Haute-Marne"),
      z("FR-54", "Meurthe-et-Moselle"), z("FR-55", "Meuse"), z("FR-57", "Moselle"), z("FR-67", "Bas-Rhin"),
      z("FR-68", "Haut-Rhin"), z("FR-88", "Vosges"),
    ]),
    z("FR-HDF", "Hauts-de-France", [
      z("FR-02", "Aisne"), z("FR-59", "Nord"), z("FR-60", "Oise"), z("FR-62", "Pas-de-Calais"), z("FR-80", "Somme"),
    ]),
    z("FR-IDF", "Île-de-France", [
      z("FR-75C", "Paris"), z("FR-77", "Seine-et-Marne"), z("FR-78", "Yvelines"), z("FR-91", "Essonne"),
      z("FR-92", "Hauts-de-Seine"), z("FR-93", "Seine-Saint-Denis"), z("FR-94", "Val-de-Marne"),
      z("FR-95", "Val-d'Oise"),
    ]),
    z("FR-NOR", "Normandie", [
      z("FR-14", "Calvados"), z("FR-27", "Eure"), z("FR-50", "Manche"), z("FR-61", "Orne"), z("FR-76", "Seine-Maritime"),
    ]),
    z("FR-NAQ", "Nouvelle-Aquitaine", [
      z("FR-16", "Charente"), z("FR-17", "Charente-Maritime"), z("FR-19", "Corrèze"), z("FR-23", "Creuse"),
      z("FR-24", "Dordogne"), z("FR-33", "Gironde"), z("FR-40", "Landes"), z("FR-47", "Lot-et-Garonne"),
      z("FR-64", "Pyrénées-Atlantiques"), z("FR-79", "Deux-Sèvres"), z("FR-86", "Vienne"), z("FR-87", "Haute-Vienne"),
    ]),
    z("FR-OCC", "Occitanie", [
      z("FR-09", "Ariège"), z("FR-11", "Aude"), z("FR-12", "Aveyron"), z("FR-30", "Gard"),
      z("FR-31", "Haute-Garonne"), z("FR-32", "Gers"), z("FR-34", "Hérault"), z("FR-46", "Lot"),
      z("FR-48", "Lozère"), z("FR-65", "Hautes-Pyrénées"), z("FR-66", "Pyrénées-Orientales"),
      z("FR-81", "Tarn"), z("FR-82", "Tarn-et-Garonne"),
    ]),
    z("FR-PDL", "Pays de la Loire", [
      z("FR-44", "Loire-Atlantique"), z("FR-49", "Maine-et-Loire"), z("FR-53", "Mayenne"),
      z("FR-72", "Sarthe"), z("FR-85", "Vendée"),
    ]),
    z("FR-PAC", "Provence-Alpes-Côte d'Azur", [
      z("FR-04", "Alpes-de-Haute-Provence"), z("FR-05", "Hautes-Alpes"), z("FR-06", "Alpes-Maritimes"),
      z("FR-13", "Bouches-du-Rhône"), z("FR-83", "Var"), z("FR-84", "Vaucluse"),
    ]),
  ],
  ch: [
    z("CH-AG", "Argovie"), z("CH-AI", "Appenzell Rhodes-Intérieures"), z("CH-AR", "Appenzell Rhodes-Extérieures"),
    z("CH-BE", "Berne"), z("CH-BL", "Bâle-Campagne"), z("CH-BS", "Bâle-Ville"), z("CH-FR", "Fribourg"),
    z("CH-GE", "Genève"), z("CH-GL", "Glaris"), z("CH-GR", "Grisons"), z("CH-JU", "Jura"),
    z("CH-LU", "Lucerne"), z("CH-NE", "Neuchâtel"), z("CH-NW", "Nidwald"), z("CH-OW", "Obwald"),
    z("CH-SG", "Saint-Gall"), z("CH-SH", "Schaffhouse"), z("CH-SO", "Soleure"), z("CH-SZ", "Schwyz"),
    z("CH-TG", "Thurgovie"), z("CH-TI", "Tessin"), z("CH-UR", "Uri"), z("CH-VD", "Vaud"),
    z("CH-VS", "Valais"), z("CH-ZG", "Zoug"), z("CH-ZH", "Zurich"),
  ],
  lu: [
    z("LU-CA", "Capellen"), z("LU-CL", "Clervaux"), z("LU-DI", "Diekirch"), z("LU-EC", "Echternach"),
    z("LU-ES", "Esch-sur-Alzette"), z("LU-GR", "Grevenmacher"), z("LU-LU", "Luxembourg"),
    z("LU-ME", "Mersch"), z("LU-RD", "Redange"), z("LU-RM", "Remich"), z("LU-VD", "Vianden"), z("LU-WI", "Wiltz"),
  ],
};

/** Libellé d'une zone à partir de son code (régions et départements compris). */
export function zoneLabel(code: string): string {
  for (const zones of Object.values(ZONES)) {
    for (const zz of zones) {
      if (zz.code === code) return zz.label;
      const child = zz.children?.find((c) => c.code === code);
      if (child) return child.label;
    }
  }
  return code;
}

/** Tous les codes de zone valides d'un pays (régions et départements). Sert aussi de liste blanche pour les requêtes Overpass. */
export function zoneCodes(country: MapsCountry): Set<string> {
  return new Set(ZONES[country].flatMap((zz) => [zz.code, ...(zz.children ?? []).map((c) => c.code)]));
}
export const isMapsCountry = (c: string): c is MapsCountry => c === "be" || c === "fr" || c === "ch" || c === "lu";
