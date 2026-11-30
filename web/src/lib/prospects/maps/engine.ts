// Moteur des listes « Prospects - Maps ».
//
// 1. Recherche : OpenStreetMap par défaut (catégories x zones de la liste).
// 2. Découverte complémentaire (option) : Google Places, pour les communes choisies.
// 3. Enrichissement des établissements sans téléphone ou e-mail :
//      a) site web de l'établissement (gratuit)
//      b) Google Places (si connecté et activé sur la liste)
//
// Le paramètre `supabase` est un client Supabase (serveur ou service role pour le cron).

import "server-only";
import { supabaseAdmin } from "../../supabase/server";
import { MAPS_CATEGORIES, categoryFromOsmTags } from "./categories";
import { overpass, osmFields, resolveCityArea, normalizePhone } from "./osm";
import { findContactOnWebsite } from "./website";
import { findPlace, discoverPlaces } from "./google";
import { zoneCodes } from "./zones";

// Le moteur tourne côté serveur avec la clé service : l'appelant a déjà vérifié l'utilisateur et son espace.
type SB = ReturnType<typeof supabaseAdmin>;

export interface MapsList {
  id: string;
  workspace_id: string;
  name: string;
  country: "be" | "fr" | "ch" | "lu";
  regions: string[];
  cities: string[];
  categories: string[];
  enrich_website: boolean;
  enrich_google: boolean;
  google_discovery: boolean;
}

const MAX_PER_RUN = 5000; // garde-fou par exécution de liste

async function getIntegration(supabase: SB, workspaceId: string, provider: string) {
  const { data } = await supabase
    .from("integrations")
    .select("access_token, config")
    .eq("workspace_id", workspaceId)
    .eq("provider", provider)
    .maybeSingle();
  return data as { access_token: string | null; config: { endpoint?: string | null } | null } | null;
}

function buildOverpassQuery(areaSelector: string, categories: string[]) {
  const parts = categories.flatMap((k) =>
    (MAPS_CATEGORIES[k]?.osm ?? []).map((f) => `nwr${f}["name"](area.z);`)
  );
  return `[out:json][timeout:180][maxsize:536870912];${areaSelector}->.z;(${parts.join("")});out center tags;`;
}

interface Found {
  osm_id?: string | null;
  google_place_id?: string | null;
  name: string;
  category: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  postcode: string | null;
  city: string | null;
  region: string | null;
  lat: number | null;
  lon: number | null;
  details: Record<string, string>;
  phone_source: "osm" | "google" | null;
  email_source: "osm" | null;
}

/** Exécute une liste : recherche, enregistrement sans doublons. Renvoie le nombre de nouveaux. */
export async function runMapsList(list: MapsList, supabase: SB = supabaseAdmin()) {
  const osm = await getIntegration(supabase, list.workspace_id, "osm");
  if (!osm) throw new Error("Connectez OpenStreetMap dans Réglages › Intégrations");
  const google = await getIntegration(supabase, list.workspace_id, "google_places");
  const endpoint = osm.config?.endpoint ?? null;

  const found = new Map<string, Found>();

  // Zones : communes si renseignées (plus précis), sinon provinces/régions
  const zones: { selector: string; region: string | null }[] = [];
  if (list.cities.length) {
    for (const city of list.cities) {
      const a = await resolveCityArea(city, list.country);
      zones.push({ selector: `area(id:${a.areaId})`, region: list.regions[0] ?? null });
    }
  } else {
    const allowed = zoneCodes(list.country);
    for (const code of list.regions.filter((r) => allowed.has(r))) {
      zones.push({ selector: `area["ISO3166-2"="${code}"]["boundary"="administrative"]`, region: code });
    }
  }
  if (!zones.length) throw new Error("Choisissez au moins une province/région ou une commune");

  // 1. OpenStreetMap
  for (const zone of zones) {
    const categories = list.categories.filter((k) => k in MAPS_CATEGORIES);
    if (!categories.length) throw new Error("Choisissez au moins une catégorie");
    const elements = await overpass(buildOverpassQuery(zone.selector, categories), endpoint);
    for (const e of elements) {
      if (found.size >= MAX_PER_RUN) break;
      const f = osmFields(e);
      if (!f.name || found.has(f.osm_id)) continue;
      found.set(f.osm_id, {
        ...f,
        name: f.name,
        category: categoryFromOsmTags(e.tags ?? {}, list.categories),
        region: zone.region,
        phone_source: f.phone ? "osm" : null,
        email_source: f.email ? "osm" : null,
      });
    }
  }

  // 2. Découverte Google (option) : uniquement par commune, Google limitant à 60 résultats par requête
  if (list.google_discovery && google?.access_token && list.cities.length) {
    for (const city of list.cities) {
      for (const key of list.categories) {
        const c = MAPS_CATEGORIES[key];
        if (!c) continue;
        const places = await discoverPlaces(google.access_token, {
          query: `${c.googleQuery ?? c.label} ${city}`,
          includedType: c.google,
          regionCode: list.country,
        }).catch(() => []);
        for (const p of places) {
          const dup = [...found.values()].some(
            (x) => x.google_place_id === p.place_id || (sameName(x.name, p.name) && near(x, p))
          );
          if (dup) continue;
          found.set(`g:${p.place_id}`, {
            google_place_id: p.place_id,
            osm_id: null,
            name: p.name,
            category: key,
            phone: p.phone,
            email: null,
            website: p.website,
            address: p.address,
            postcode: p.postcode,
            city: p.city,
            region: list.regions[0] ?? null,
            lat: p.lat,
            lon: p.lon,
            details: {},
            phone_source: p.phone ? "google" : null,
            email_source: null,
          });
        }
      }
    }
  }

  // 3. Enregistrement sans doublons (par osm_id / google_place_id)
  const items = [...found.values()];
  let created = 0;
  for (let i = 0; i < items.length; i += 500) {
    const chunk = items.slice(i, i + 500);
    const osmIds = chunk.map((x) => x.osm_id).filter(Boolean) as string[];
    const gIds = chunk.map((x) => x.google_place_id).filter(Boolean) as string[];

    const existing: { id: string; osm_id: string | null; google_place_id: string | null }[] = [];
    if (osmIds.length) {
      const { data } = await supabase
        .from("maps_prospects")
        .select("id, osm_id, google_place_id")
        .eq("workspace_id", list.workspace_id)
        .in("osm_id", osmIds);
      existing.push(...(data ?? []));
    }
    if (gIds.length) {
      const { data } = await supabase
        .from("maps_prospects")
        .select("id, osm_id, google_place_id")
        .eq("workspace_id", list.workspace_id)
        .in("google_place_id", gIds);
      existing.push(...(data ?? []));
    }
    const known = new Set(existing.flatMap((e) => [e.osm_id, e.google_place_id].filter(Boolean)));

    if (existing.length) {
      await supabase.rpc("maps_add_list", { p_ids: existing.map((e) => e.id), p_list: list.id });
    }

    const fresh = chunk
      .filter((x) => !known.has(x.osm_id ?? "") && !known.has(x.google_place_id ?? ""))
      .map((x) => ({
        workspace_id: list.workspace_id,
        list_ids: [list.id],
        name: x.name,
        category: x.category,
        phone: x.phone,
        email: x.email,
        website: x.website,
        address: x.address,
        postcode: x.postcode,
        city: x.city,
        region: x.region,
        country: list.country,
        lat: x.lat,
        lon: x.lon,
        osm_id: x.osm_id ?? null,
        google_place_id: x.google_place_id ?? null,
        phone_source: x.phone_source,
        email_source: x.email_source,
        enrich_status: x.phone && x.email ? "done" : "pending",
        details: x.details,
      }));
    if (fresh.length) {
      const { error } = await supabase.from("maps_prospects").insert(fresh);
      if (error) throw new Error(error.message);
      created += fresh.length;
    }
  }

  await supabase
    .from("maps_lists")
    .update({
      last_run_at: new Date().toISOString(),
      last_run_new: created,
      last_run_total: items.length,
      last_error: found.size >= MAX_PER_RUN ? `Limite de ${MAX_PER_RUN} établissements atteinte : affinez par département ou commune.` : null,
    })
    .eq("id", list.id);

  return { total: items.length, created };
}

/**
 * Complète les établissements sans téléphone ou sans e-mail, jusqu'à `deadline` (ms epoch).
 * À appeler après une exécution de liste et par le cron.
 */
export async function enrichPending(
  workspaceId: string,
  opts: { deadline: number; batch?: number; googleBudget?: number },
  supabase: SB = supabaseAdmin(),
) {
  const google = await getIntegration(supabase, workspaceId, "google_places");
  const { data: lists } = await supabase
    .from("maps_lists")
    .select("id, enrich_website, enrich_google")
    .eq("workspace_id", workspaceId);
  const listOpts = new Map<string, { w: boolean; g: boolean }>(
    (lists ?? []).map((l: { id: string; enrich_website: boolean; enrich_google: boolean }) => [l.id, { w: l.enrich_website, g: l.enrich_google }])
  );

  let googleLeft = opts.googleBudget ?? 200; // plafond d'appels Google par exécution (maîtrise du coût)
  let done = 0;

  while (Date.now() < opts.deadline) {
    const { data: rows } = await supabase
      .from("maps_prospects")
      .select("id, name, city, lat, lon, website, phone, email, list_ids, google_place_id")
      .eq("workspace_id", workspaceId)
      .eq("enrich_status", "pending")
      .limit(opts.batch ?? 20);
    if (!rows?.length) break;

    for (const r of rows) {
      if (Date.now() >= opts.deadline) break;
      const useWebsite = r.list_ids.some((id: string) => listOpts.get(id)?.w ?? true);
      const useGoogle = r.list_ids.some((id: string) => listOpts.get(id)?.g ?? true) && !!google?.access_token;

      const patch: Record<string, unknown> = {};
      let website = r.website as string | null;

      // b) Google d'abord si pas de site (pour récupérer le site + le téléphone)
      const tryGoogle = async () => {
        if (!useGoogle || googleLeft <= 0) return;
        googleLeft--;
        const p = await findPlace(google!.access_token!, { name: r.name, city: r.city, lat: r.lat, lon: r.lon }).catch(() => null);
        if (!p) return;
        patch.google_place_id = r.google_place_id ?? p.place_id;
        if (!r.phone && !patch.phone && p.phone) {
          patch.phone = p.phone;
          patch.phone_source = "google";
        }
        if (!website && p.website) {
          website = p.website;
          patch.website = p.website;
        }
      };

      // a) Site web (gratuit)
      if (useWebsite && website) {
        const c = await findContactOnWebsite(website);
        if (!r.phone && c.phone) {
          patch.phone = normalizePhone(c.phone) ?? c.phone;
          patch.phone_source = "website";
        }
        if (!r.email && c.email) {
          patch.email = c.email;
          patch.email_source = "website";
        }
      }
      // b) Google si le téléphone manque encore (Google ne fournit pas d'e-mail)
      if (!r.phone && !patch.phone) await tryGoogle();
      // Site découvert via Google : on y cherche l'e-mail
      if (useWebsite && !r.website && website && !r.email && !patch.email) {
        const c = await findContactOnWebsite(website);
        if (c.email) {
          patch.email = c.email;
          patch.email_source = "website";
        }
        if (!r.phone && !patch.phone && c.phone) {
          patch.phone = c.phone;
          patch.phone_source = "website";
        }
      }

      const found = Object.keys(patch).length > 0;
      await supabase
        .from("maps_prospects")
        .update({
          ...patch,
          enrich_status: found ? "done" : useWebsite || useGoogle ? "failed" : "skipped",
          enriched_at: new Date().toISOString(),
        })
        .eq("id", r.id);
      done++;
    }
  }
  return { enriched: done, googleCallsLeft: googleLeft };
}

function norm(s: string) {
  return s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/[^a-z0-9]+/g, " ").trim();
}
function sameName(a: string, b: string) {
  return norm(a) === norm(b);
}
function near(a: { lat: number | null; lon: number | null }, b: { lat: number | null; lon: number | null }) {
  if (a.lat == null || a.lon == null || b.lat == null || b.lon == null) return true;
  return Math.abs(a.lat - b.lat) < 0.002 && Math.abs(a.lon - b.lon) < 0.003; // ~200 m
}
