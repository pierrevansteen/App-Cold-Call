import "server-only";
// Accès bas niveau à OpenStreetMap (gratuit, sans clé).
// Données sous licence ODbL : afficher « © les contributeurs d'OpenStreetMap » là où elles apparaissent.
//
// Règles d'usage des serveurs publics (sinon blocage) :
// - Nominatim (géocodage des communes) : 1 requête/seconde max, User-Agent avec un contact.
// - Overpass : usage raisonnable (< 10 000 requêtes/jour). Gros volumes : serveur dédié.
//
// Variable d'environnement Vercel : OSM_CONTACT_EMAIL (contact transmis aux serveurs OSM).

const USER_AGENT = `FLUGIA-Appels/1.0 (contact: ${process.env.OSM_CONTACT_EMAIL ?? "non renseigné"})`;
const NOMINATIM = "https://nominatim.openstreetmap.org/search";
export const OVERPASS_ENDPOINTS = [
  "https://overpass-api.de/api/interpreter",
  "https://overpass.kumi.systems/api/interpreter",
];

export interface OsmElement {
  type: "node" | "way" | "relation";
  id: number;
  lat?: number;
  lon?: number;
  center?: { lat: number; lon: number };
  tags?: Record<string, string>;
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
let lastNominatim = 0;

/** Commune ("Liège", "Lyon") -> identifiant de zone Overpass. Respecte 1 requête/seconde. */
export async function resolveCityArea(city: string, countryCode: string) {
  const wait = 1100 - (Date.now() - lastNominatim);
  if (wait > 0) await sleep(wait);
  lastNominatim = Date.now();
  const url = `${NOMINATIM}?format=jsonv2&limit=5&countrycodes=${countryCode}&q=${encodeURIComponent(city)}`;
  const res = await fetch(url, { headers: { "User-Agent": USER_AGENT, "Accept-Language": "fr" } });
  if (!res.ok) throw new Error(`Géocodage impossible (${res.status})`);
  const list = (await res.json()) as { osm_type: string; osm_id: number | string; display_name: string }[];
  const rel = list.find((r) => r.osm_type === "relation");
  if (!rel) throw new Error(`Commune introuvable : « ${city} »`);
  return { areaId: 3600000000 + Number(rel.osm_id), label: rel.display_name };
}

/** Exécute une requête Overpass, avec bascule sur un serveur de secours. */
export async function overpass(query: string, customEndpoint?: string | null): Promise<OsmElement[]> {
  let lastErr: unknown;
  const endpoints = customEndpoint ? [customEndpoint, ...OVERPASS_ENDPOINTS] : OVERPASS_ENDPOINTS;
  for (const endpoint of endpoints) {
    for (let attempt = 0; attempt < 2; attempt++) {
      try {
        const res = await fetch(endpoint, {
          method: "POST",
          headers: { "User-Agent": USER_AGENT, "Content-Type": "application/x-www-form-urlencoded" },
          body: "data=" + encodeURIComponent(query),
        });
        if (res.status === 429 || res.status === 504) {
          await sleep(4000);
          continue;
        }
        if (!res.ok) throw new Error(`Overpass ${res.status}`);
        const json = (await res.json()) as { elements?: OsmElement[]; remark?: string };
        // Overpass répond 200 avec une remarque quand la requête a été coupée (délai, mémoire) : résultat incomplet
        if (json.remark && /runtime error|timed out|out of memory/i.test(json.remark)) throw new Error(`Overpass : ${json.remark.slice(0, 160)}`);
        return json.elements ?? [];
      } catch (e) {
        lastErr = e;
      }
    }
  }
  throw lastErr ?? new Error("OpenStreetMap indisponible");
}

/** Test de connexion utilisé par la carte Réglages : compte les restaurants nommés de la province de Liège. */
export async function testOsmConnection(customEndpoint?: string | null) {
  const t0 = Date.now();
  const q = `[out:json][timeout:60];area["ISO3166-2"="BE-WLG"]["boundary"="administrative"]->.z;nwr["amenity"="restaurant"]["name"](area.z);out count;`;
  const el = await overpass(q, customEndpoint);
  const count = Number(el?.[0]?.tags?.total ?? 0);
  if (!count) throw new Error("OpenStreetMap a répondu sans résultat");
  return { sampleZone: "province de Liège", restaurants: count, ms: Date.now() - t0 };
}

/** Champs utiles d'un élément OSM. */
export function osmFields(e: OsmElement) {
  const t = e.tags ?? {};
  const g = (k: string) => t[k] || t[`contact:${k}`] || null;
  const details: Record<string, string> = {};
  for (const k of ["cuisine", "stars", "brand", "operator", "opening_hours", "takeaway", "delivery"]) {
    if (t[k]) details[k] = t[k];
  }
  return {
    osm_id: `${e.type}/${e.id}`,
    name: t.name ?? null,
    phone: normalizePhone(g("phone") || g("mobile")),
    email: (g("email") || "").split(/[;,\s]/)[0] || null,
    website: g("website") || g("url"),
    address: [t["addr:street"], t["addr:housenumber"]].filter(Boolean).join(" ") || null,
    postcode: t["addr:postcode"] || null,
    city: t["addr:city"] || null,
    lat: e.lat ?? e.center?.lat ?? null,
    lon: e.lon ?? e.center?.lon ?? null,
    details,
  };
}

export function normalizePhone(p: string | null | undefined) {
  if (!p) return null;
  const first = p.split(/[;,]/)[0].trim();
  return first.replace(/[^\d+]/g, "").length >= 8 ? first : null;
}
