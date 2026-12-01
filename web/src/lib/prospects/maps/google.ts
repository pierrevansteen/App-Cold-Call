import "server-only";
// Secours n°2 : API Google Places (New). Payante à l'usage au-delà du crédit gratuit mensuel.
// Clé à créer dans Google Cloud (API « Places API (New) » activée), collée dans Réglages › Intégrations.
//
// ⚠️ Conditions Google Maps Platform : seul l'identifiant de lieu (place_id) peut être conservé
// sans limite. Les autres contenus (téléphone, site…) ne doivent pas être stockés plus de 30 jours
// sans être rafraîchis. Le moteur garde donc place_id + date d'enrichissement, et rafraîchit.

const BASE = "https://places.googleapis.com/v1/places:searchText";
const FIELDS = [
  "places.id",
  "places.displayName",
  "places.formattedAddress",
  "places.nationalPhoneNumber",
  "places.internationalPhoneNumber",
  "places.websiteUri",
  "places.location",
  "places.addressComponents",
].join(",");

export interface GooglePlace {
  place_id: string;
  name: string;
  phone: string | null;
  website: string | null;
  address: string | null;
  postcode: string | null;
  city: string | null;
  lat: number | null;
  lon: number | null;
}

async function searchPage(apiKey: string, body: Record<string, unknown>): Promise<{ places: GooglePlace[]; next: string | null }> {
  const res = await fetch(BASE, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "X-Goog-Api-Key": apiKey,
      "X-Goog-FieldMask": FIELDS + ",nextPageToken",
    },
    body: JSON.stringify({ languageCode: "fr", ...body }),
  });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(`Google Places : ${data?.error?.message ?? `erreur ${res.status}`}`);
  return { places: ((data.places ?? []) as RawPlace[]).map(toPlace), next: (data.nextPageToken as string | undefined) ?? null };
}

const searchText = async (apiKey: string, body: Record<string, unknown>) => (await searchPage(apiKey, body)).places;

interface RawPlace {
  id: string;
  displayName?: { text?: string };
  formattedAddress?: string;
  nationalPhoneNumber?: string;
  internationalPhoneNumber?: string;
  websiteUri?: string;
  location?: { latitude?: number; longitude?: number };
  addressComponents?: { types?: string[]; longText?: string }[];
}

function toPlace(p: RawPlace): GooglePlace {
  const comp = (type: string) => p.addressComponents?.find((c) => c.types?.includes(type))?.longText ?? null;
  return {
    place_id: p.id,
    name: p.displayName?.text ?? "",
    phone: p.internationalPhoneNumber ?? p.nationalPhoneNumber ?? null,
    website: p.websiteUri ?? null,
    address: p.formattedAddress ?? null,
    postcode: comp("postal_code"),
    city: comp("locality"),
    lat: p.location?.latitude ?? null,
    lon: p.location?.longitude ?? null,
  };
}

/** Retrouve un établissement précis (nom + position) pour compléter téléphone et site. */
export async function findPlace(
  apiKey: string,
  q: { name: string; city?: string | null; lat?: number | null; lon?: number | null }
): Promise<GooglePlace | null> {
  const body: Record<string, unknown> = {
    textQuery: [q.name, q.city].filter(Boolean).join(" "),
    maxResultCount: 1,
  };
  if (q.lat != null && q.lon != null) {
    body.locationBias = { circle: { center: { latitude: q.lat, longitude: q.lon }, radius: 300 } };
  }
  const [place] = await searchText(apiKey, body);
  if (!place) return null;
  // Garde-fou : on refuse un résultat dont le nom ne ressemble pas du tout
  return similar(place.name, q.name) ? place : null;
}

/**
 * Découverte : établissements d'une catégorie dans une zone. Google renvoie 20 lieux par page et 3 pages au maximum.
 * `take()` est appelé avant chaque page (1 requête facturable) : il renvoie false quand le quota est atteint.
 */
export async function discoverPlaces(
  apiKey: string,
  q: { query: string; includedType?: string; regionCode: string },
  take: () => boolean,
): Promise<GooglePlace[]> {
  const body: Record<string, unknown> = { textQuery: q.query, regionCode: q.regionCode.toUpperCase(), pageSize: 20 };
  if (q.includedType) body.includedType = q.includedType;
  const out: GooglePlace[] = [];
  let token: string | null = null;
  for (let page = 0; page < 3; page++) {
    if (!take()) break;
    const r: { places: GooglePlace[]; next: string | null } = await searchPage(apiKey, token ? { ...body, pageToken: token } : body);
    out.push(...r.places);
    token = r.next;
    if (!token) break;
  }
  return out;
}

export async function testGoogleKey(apiKey: string) {
  const places = await searchText(apiKey, { textQuery: "restaurant Liège", maxResultCount: 1 });
  if (!places.length) throw new Error("Clé acceptée mais aucun résultat");
  return { sample: places[0].name };
}

function norm(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
function similar(a: string, b: string) {
  const A = new Set(norm(a).split(" ").filter((w) => w.length > 2));
  const B = norm(b).split(" ").filter((w) => w.length > 2);
  if (!B.length || !A.size) return norm(a).includes(norm(b)) || norm(b).includes(norm(a));
  return B.some((w) => A.has(w));
}
