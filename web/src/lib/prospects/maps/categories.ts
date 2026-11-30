// Catégories d'établissements, calquées sur celles de Google Maps.
// Pour chacune : filtres OpenStreetMap (recherche par défaut) et type Google Places (secours).
// Types Google : https://developers.google.com/maps/documentation/places/web-service/place-types

export interface MapsCategory {
  label: string;
  group: string;
  osm: string[];          // filtres Overpass, ex. '["amenity"="restaurant"]'
  google?: string;        // includedType pour Google Places (Text Search)
  googleQuery?: string;   // mot-clé de recherche si pas de type Google exact
}

export const MAPS_CATEGORIES: Record<string, MapsCategory> = {
  // Restauration
  restaurant: { label: "Restaurant", group: "Restauration", osm: ['["amenity"="restaurant"]'], google: "restaurant" },
  fast_food: { label: "Restauration rapide", group: "Restauration", osm: ['["amenity"="fast_food"]'], google: "fast_food_restaurant" },
  cafe: { label: "Café", group: "Restauration", osm: ['["amenity"="cafe"]'], google: "cafe" },
  bar: { label: "Bar / pub", group: "Restauration", osm: ['["amenity"~"^(bar|pub)$"]'], google: "bar" },
  boulangerie: { label: "Boulangerie / pâtisserie", group: "Restauration", osm: ['["shop"~"^(bakery|pastry)$"]'], google: "bakery" },
  traiteur: { label: "Traiteur", group: "Restauration", osm: ['["craft"="caterer"]', '["shop"="deli"]'], googleQuery: "traiteur" },

  // Hébergement
  hotel: { label: "Hôtel", group: "Hébergement", osm: ['["tourism"~"^(hotel|motel)$"]'], google: "hotel" },
  chambre_hotes: { label: "Chambre d'hôtes / gîte", group: "Hébergement", osm: ['["tourism"~"^(guest_house|chalet)$"]'], google: "bed_and_breakfast" },
  auberge: { label: "Auberge de jeunesse", group: "Hébergement", osm: ['["tourism"="hostel"]'], google: "hostel" },
  appart_hotel: { label: "Appart-hôtel", group: "Hébergement", osm: ['["tourism"="apartment"]'], googleQuery: "appart hôtel" },
  camping: { label: "Camping", group: "Hébergement", osm: ['["tourism"~"^(camp_site|caravan_site)$"]'], google: "campground" },

  // Santé
  medecin: { label: "Médecin", group: "Santé", osm: ['["amenity"="doctors"]', '["healthcare"="doctor"]'], google: "doctor" },
  dentiste: { label: "Dentiste", group: "Santé", osm: ['["amenity"="dentist"]', '["healthcare"="dentist"]'], google: "dentist" },
  kine: { label: "Kinésithérapeute", group: "Santé", osm: ['["healthcare"="physiotherapist"]'], google: "physiotherapist" },
  pharmacie: { label: "Pharmacie", group: "Santé", osm: ['["amenity"="pharmacy"]'], google: "pharmacy" },
  opticien: { label: "Opticien", group: "Santé", osm: ['["shop"="optician"]'], googleQuery: "opticien" },
  veterinaire: { label: "Vétérinaire", group: "Santé", osm: ['["amenity"="veterinary"]'], google: "veterinary_care" },
  clinique: { label: "Clinique / centre médical", group: "Santé", osm: ['["amenity"="clinic"]', '["healthcare"="clinic"]'], googleQuery: "centre médical" },

  // Beauté & bien-être
  coiffeur: { label: "Salon de coiffure", group: "Beauté & bien-être", osm: ['["shop"="hairdresser"]'], google: "hair_salon" },
  institut_beaute: { label: "Institut de beauté", group: "Beauté & bien-être", osm: ['["shop"="beauty"]'], google: "beauty_salon" },
  spa: { label: "Spa / massage", group: "Beauté & bien-être", osm: ['["leisure"="spa"]', '["shop"="massage"]'], google: "spa" },
  salle_sport: { label: "Salle de sport", group: "Beauté & bien-être", osm: ['["leisure"="fitness_centre"]'], google: "gym" },

  // Automobile
  garage: { label: "Garage automobile", group: "Automobile", osm: ['["shop"="car_repair"]'], google: "car_repair" },
  concession: { label: "Concessionnaire automobile", group: "Automobile", osm: ['["shop"="car"]'], google: "car_dealer" },
  pneus: { label: "Pneus", group: "Automobile", osm: ['["shop"="tyres"]'], googleQuery: "pneus" },
  carrosserie: { label: "Carrosserie", group: "Automobile", osm: ['["craft"="car_body"]', '["shop"="car_repair"]["service:vehicle:body_repair"="yes"]'], googleQuery: "carrosserie" },
  location_voiture: { label: "Location de voitures", group: "Automobile", osm: ['["amenity"="car_rental"]'], google: "car_rental" },
  auto_ecole: { label: "Auto-école", group: "Automobile", osm: ['["amenity"="driving_school"]'], googleQuery: "auto-école" },

  // Services aux entreprises & professions libérales
  comptable: { label: "Expert-comptable", group: "Services professionnels", osm: ['["office"~"^(accountant|tax_advisor)$"]'], google: "accounting" },
  avocat: { label: "Avocat", group: "Services professionnels", osm: ['["office"="lawyer"]'], google: "lawyer" },
  notaire: { label: "Notaire", group: "Services professionnels", osm: ['["office"="notary"]'], googleQuery: "notaire" },
  agence_immo: { label: "Agence immobilière", group: "Services professionnels", osm: ['["office"="estate_agent"]', '["shop"="estate_agent"]'], google: "real_estate_agency" },
  assurance: { label: "Agence d'assurance", group: "Services professionnels", osm: ['["office"="insurance"]'], google: "insurance_agency" },
  architecte: { label: "Architecte", group: "Services professionnels", osm: ['["office"="architect"]'], googleQuery: "architecte" },
  agence_voyage: { label: "Agence de voyages", group: "Services professionnels", osm: ['["shop"="travel_agency"]'], google: "travel_agency" },
  agence_interim: { label: "Agence d'intérim", group: "Services professionnels", osm: ['["office"="employment_agency"]'], googleQuery: "agence intérim" },
  informatique: { label: "Services informatiques", group: "Services professionnels", osm: ['["office"="it"]', '["shop"="computer"]'], googleQuery: "services informatiques" },

  // Artisans & bâtiment
  plombier: { label: "Plombier / chauffagiste", group: "Artisans & bâtiment", osm: ['["craft"~"^(plumber|hvac)$"]'], google: "plumber" },
  electricien: { label: "Électricien", group: "Artisans & bâtiment", osm: ['["craft"="electrician"]'], google: "electrician" },
  menuisier: { label: "Menuisier", group: "Artisans & bâtiment", osm: ['["craft"~"^(carpenter|joiner)$"]'], googleQuery: "menuisier" },
  peintre: { label: "Peintre en bâtiment", group: "Artisans & bâtiment", osm: ['["craft"="painter"]'], google: "painter" },
  couvreur: { label: "Couvreur", group: "Artisans & bâtiment", osm: ['["craft"="roofer"]'], google: "roofing_contractor" },
  entreprise_construction: { label: "Entreprise de construction", group: "Artisans & bâtiment", osm: ['["office"="construction_company"]', '["craft"="builder"]'], google: "general_contractor" },

  // Commerce
  fleuriste: { label: "Fleuriste", group: "Commerce", osm: ['["shop"="florist"]'], google: "florist" },
  vetements: { label: "Magasin de vêtements", group: "Commerce", osm: ['["shop"~"^(clothes|boutique)$"]'], google: "clothing_store" },
  meubles: { label: "Magasin de meubles", group: "Commerce", osm: ['["shop"="furniture"]'], google: "furniture_store" },
  bricolage: { label: "Magasin de bricolage", group: "Commerce", osm: ['["shop"~"^(doityourself|hardware)$"]'], google: "home_improvement_store" },
  electromenager: { label: "Électroménager / électronique", group: "Commerce", osm: ['["shop"~"^(electronics|appliance)$"]'], google: "electronics_store" },
  supermarche: { label: "Supermarché", group: "Commerce", osm: ['["shop"="supermarket"]'], google: "supermarket" },
  bijouterie: { label: "Bijouterie", group: "Commerce", osm: ['["shop"="jewelry"]'], google: "jewelry_store" },

  // Éducation & loisirs
  creche: { label: "Crèche", group: "Éducation & loisirs", osm: ['["amenity"="kindergarten"]'], google: "child_care_agency" },
  ecole_privee: { label: "École / centre de formation", group: "Éducation & loisirs", osm: ['["amenity"~"^(school|college|language_school|music_school)$"]'], googleQuery: "centre de formation" },
  salle_evenement: { label: "Salle d'événements", group: "Éducation & loisirs", osm: ['["amenity"~"^(events_venue|conference_centre)$"]'], google: "event_venue" },
};

export type MapsCategoryKey = keyof typeof MAPS_CATEGORIES;

/** Catégories regroupées pour l'affichage du formulaire. */
export function categoriesByGroup() {
  const groups: Record<string, { key: string; label: string }[]> = {};
  for (const [key, c] of Object.entries(MAPS_CATEGORIES)) {
    (groups[c.group] ??= []).push({ key, label: c.label });
  }
  return groups;
}

/** Retrouve la catégorie FLUGIA d'un élément OSM à partir de ses tags. */
export function categoryFromOsmTags(tags: Record<string, string>, among: string[]): string | null {
  for (const key of among) {
    const c = MAPS_CATEGORIES[key];
    if (!c) continue;
    for (const f of c.osm) {
      if (matchesFilter(tags, f)) return key;
    }
  }
  return null;
}

// Interprète les filtres simples utilisés ci-dessus : ["k"="v"] et ["k"~"^(a|b)$"], éventuellement enchaînés.
function matchesFilter(tags: Record<string, string>, filter: string) {
  const parts = filter.match(/\["[^"]+"(?:=|~)"[^"]+"\]/g) ?? [];
  return parts.every((p) => {
    const m = p.match(/^\["([^"]+)"(=|~)"([^"]+)"\]$/);
    if (!m) return false;
    const v = tags[m[1]];
    if (v === undefined) return false;
    return m[2] === "=" ? v === m[3] : new RegExp(m[3]).test(v);
  });
}
