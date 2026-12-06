"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { REQUIRED_FEEDBACK, STATUSES } from "@/lib/prospects/taxonomy";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { isMapsCountry, zoneCodes } from "@/lib/prospects/maps/zones";
import { autoSourceWorkspace, runMapsList, type MapsList } from "@/lib/prospects/maps/engine";
import { testOsmConnection } from "@/lib/prospects/maps/osm";
import { testGoogleKey } from "@/lib/prospects/maps/google";
import { isContactCountry, isMapsOrigin } from "@/lib/prospects/maps/origins";
import { CONNECTORS, isDiscoveryProvider, testConnector, type ConnectorId, type DiscoveryProvider } from "@/lib/prospects/maps/connectors";

type Result = { ok?: boolean; error?: string; message?: string } | null;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function viewer() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  return v;
}

const refreshPaths = () => {
  revalidatePath("/prospects-maps");
  revalidatePath("/reglages/listes");
};

/**
 * En arrière-plan : recherche immédiate des listes demandées, puis sourcing automatique de l'espace
 * par ordre de priorité (sites web, Google dans le quota, découverte) dans le temps restant.
 */
function runInBackground(workspaceId: string, lists: MapsList[]) {
  after(async () => {
    const started = Date.now();
    for (const l of lists) {
      if (Date.now() - started > 150_000) break;
      try {
        await runMapsList(l);
        await supabaseAdmin().from("maps_lists").update({ completed_at: null }).eq("id", l.id);
      } catch (e) {
        await supabaseAdmin().from("maps_lists").update({ last_error: msg(e), last_run_at: new Date().toISOString() }).eq("id", l.id);
      }
    }
    await autoSourceWorkspace(workspaceId, { deadline: started + 285_000 }).catch((e) => console.error("autoSourceWorkspace", e));
  });
}

// ───────────── Listes Maps (Réglages › Listes de prospection) ─────────────

function parseList(form: FormData) {
  const country = String(form.get("country") ?? "");
  if (!isMapsCountry(country)) return { error: "Choisissez un pays." } as const;
  const allowed = zoneCodes(country);
  const regions = [...new Set(form.getAll("regions").map(String))].filter((r) => allowed.has(r));
  const cities = String(form.get("cities") ?? "")
    .split(/[\n,;]+/)
    .map((s) => s.trim().slice(0, 80))
    .filter(Boolean)
    .slice(0, 20);
  const categories = [...new Set(form.getAll("categories").map(String))].filter((k) => k in MAPS_CATEGORIES);
  const name = String(form.get("name") ?? "").trim().slice(0, 120);
  if (!name) return { error: "Donnez un nom à la liste." } as const;
  if (!categories.length) return { error: "Choisissez au moins une catégorie." } as const;
  if (!regions.length && !cities.length) return { error: "Choisissez au moins une province, une région ou une commune." } as const;
  return {
    row: {
      name,
      country,
      regions,
      cities,
      categories,
      enrich_website: form.get("enrich_website") === "on",
      enrich_google: form.get("enrich_google") === "on",
      google_discovery: form.get("google_discovery") === "on",
      source_order: parseSourceOrder(String(form.get("source_order") ?? "")),
    },
  } as const;
}

/** Crée ou modifie une liste Maps, puis lance sa recherche en arrière-plan. */
export async function saveMapsList(_prev: Result, form: FormData): Promise<Result> {
  const v = await viewer();
  if (isDemo) return { error: "Indisponible en mode démo." };
  const p = parseList(form);
  if ("error" in p) return { error: p.error };
  const id = String(form.get("id") ?? "");
  const sb = await supabaseServer();
  // Nouvelle liste : en dernière position (la priorité se change dans Réglages › Listes)
  const { data: last } = id ? { data: null } : await sb.from("maps_lists").select("priority").eq("workspace_id", v.workspace.id).order("priority", { ascending: false }).limit(1).maybeSingle();
  const { data, error } = id
    ? await sb.from("maps_lists").update({ ...p.row, completed_at: null }).eq("id", id).eq("workspace_id", v.workspace.id).select("*").single()
    : await sb.from("maps_lists").insert({ ...p.row, workspace_id: v.workspace.id, created_by: v.user_id, priority: (last?.priority ?? 0) + 1 }).select("*").single();
  if (error || !data) return { error: error?.message ?? "Liste introuvable." };
  if (data.active) runInBackground(v.workspace.id, [data as MapsList]);
  refreshPaths();
  redirect("/reglages/listes?maps=ok");
}

/**
 * « Actualiser » une liste : nouvelle recherche OpenStreetMap de cette liste, puis sourcing automatique.
 * « Mettre à jour maintenant » (sans liste) : lance tout de suite le sourcing automatique, par ordre de priorité.
 */
export async function refreshMapsLists(listId?: string): Promise<Result> {
  const v = await viewer();
  if (isDemo) return { error: "Indisponible en mode démo." };
  let q = (await supabaseServer()).from("maps_lists").select("*").eq("workspace_id", v.workspace.id).eq("active", true);
  if (listId) q = q.eq("id", listId);
  const { data: lists } = await q;
  if (!lists?.length) return { error: "Aucune liste Maps active." };
  runInBackground(v.workspace.id, listId ? (lists as MapsList[]) : []);
  return { ok: true };
}

/** Monte ou descend une liste dans l'ordre de priorité du sourcing automatique. */
export async function moveMapsList(id: string, direction: "up" | "down") {
  const v = await viewer();
  const sb = await supabaseServer();
  const { data } = await sb.from("maps_lists").select("id,priority").eq("workspace_id", v.workspace.id).order("priority").order("created_at");
  const ids = (data ?? []).map((l) => l.id as string);
  const i = ids.indexOf(id);
  const j = direction === "up" ? i - 1 : i + 1;
  if (i < 0 || j < 0 || j >= ids.length) return;
  [ids[i], ids[j]] = [ids[j], ids[i]];
  // Renumérotation 1, 2, 3… : l'ordre reste propre même après suppressions
  await Promise.all(ids.map((lid, n) => sb.from("maps_lists").update({ priority: n + 1 }).eq("id", lid).eq("workspace_id", v.workspace.id)));
  refreshPaths();
}

export async function setMapsListActive(id: string, active: boolean) {
  const v = await viewer();
  await (await supabaseServer()).from("maps_lists").update({ active }).eq("id", id).eq("workspace_id", v.workspace.id);
  refreshPaths();
}

/** Supprime la liste ; un établissement qui n'appartient plus à aucune liste et n'a jamais été traité est supprimé aussi. */
export async function deleteMapsList(id: string) {
  const v = await viewer();
  const sb = await supabaseServer();
  const { data: rows } = await sb.from("maps_prospects").select("id,list_ids,status").eq("workspace_id", v.workspace.id).contains("list_ids", [id]);
  const drop: string[] = [];
  for (const r of rows ?? []) {
    const remaining = (r.list_ids as string[]).filter((x) => x !== id);
    if (!remaining.length && r.status === "new") drop.push(r.id);
    else await sb.from("maps_prospects").update({ list_ids: remaining }).eq("id", r.id);
  }
  for (let i = 0; i < drop.length; i += 500) await sb.from("maps_prospects").delete().in("id", drop.slice(i, i + 500));
  await sb.from("maps_lists").delete().eq("id", id).eq("workspace_id", v.workspace.id);
  refreshPaths();
}

// ───────────── Tableau « Prospects - Maps » ─────────────

/** Changement de statut simple. « Démo » et « Perdu » passent par changeProspectStatus (signal / objection obligatoire). */
export async function setMapsProspectStatus(id: string, status: string) {
  const v = await viewer();
  if (!STATUSES.some((s) => s.key === status) || REQUIRED_FEEDBACK[status]) return;
  await (await supabaseServer()).from("maps_prospects").update({ status }).eq("id", id).eq("workspace_id", v.workspace.id);
  revalidatePath("/prospects-maps");
}

/**
 * Ajout manuel d'un établissement depuis « Prospects - Maps ».
 * Refusé si un établissement de l'espace a déjà le même téléphone ou le même e-mail.
 * Avec une liste et un site web, les coordonnées manquantes sont cherchées ensuite par le sourcing automatique.
 */
export async function addMapsProspect(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await viewer();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const val = (k: string, max = 200) => String(form.get(k) ?? "").trim().slice(0, max) || null;
    const name = val("name", 160);
    if (!name) return { error: "Indiquez le nom de la société." };
    const phone = val("phone", 40);
    const email = val("email", 160)?.toLowerCase() ?? null;
    if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Adresse e-mail invalide." };
    if (phone && phone.replace(/\D/g, "").length < 6) return { error: "Numéro de téléphone invalide." };
    const website = val("website", 200);
    const country = String(form.get("country") ?? "");
    const category = String(form.get("category") ?? "");
    const status = String(form.get("status") ?? "new");
    const origin = String(form.get("origin") ?? "autre");
    if (!isMapsOrigin(origin)) return { error: "Source invalide." };
    if (!STATUSES.some((s) => s.key === status) || REQUIRED_FEEDBACK[status]) return { error: "Statut invalide." };

    const sb = await supabaseServer();
    const listId = String(form.get("list_id") ?? "");
    const { data: list } = listId ? await sb.from("maps_lists").select("id").eq("id", listId).eq("workspace_id", v.workspace.id).maybeSingle() : { data: null };
    if (listId && !list) return { error: "Liste introuvable." };

    // Doublon : même téléphone ou même e-mail dans l'espace
    const dupBy = async (col: "email" | "phone", value: string | null) =>
      value ? (await sb.from("maps_prospects").select("name").eq("workspace_id", v.workspace.id).ilike(col, value.replace(/[%_\\]/g, "\\$&")).limit(1).maybeSingle()).data : null;
    const dup = (await dupBy("email", email)) ?? (await dupBy("phone", phone));
    if (dup) return { error: `Ce contact existe déjà : ${dup.name}.` };

    const missing = !phone || !email;
    const { error } = await sb.from("maps_prospects").insert({
      workspace_id: v.workspace.id,
      list_ids: list ? [list.id] : [],
      name,
      category: category in MAPS_CATEGORIES ? category : null,
      phone,
      email,
      website,
      address: val("address"),
      postcode: val("postcode", 20),
      city: val("city", 80),
      country: isContactCountry(country) ? country : null,
      status,
      origin,
      owner_id: v.user_id,
      enrich_status: list && website && missing ? "pending" : "skipped",
      details: { manual: true, added_by: v.user_id },
    });
    if (error) return { error: error.message };
    revalidatePath("/prospects-maps");
    return { ok: true, message: `${name} ajouté.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

// ───────────── Sources (Réglages › Intégrations) ─────────────

async function admin() {
  const v = await viewer();
  if (v.role === "member") throw new Error("Réservé aux administrateurs.");
  if (isDemo) throw new Error("Indisponible en mode démo.");
  return v;
}

/** OpenStreetMap n'a pas de clé : on teste le serveur Overpass puis on active la source. */
export async function connectOsm(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    const endpoint = String(form.get("endpoint") ?? "").trim() || null;
    if (endpoint && !/^https:\/\/[^\s/]+(\/[^\s]*)?\/api\/interpreter$/.test(endpoint)) return { error: "Adresse de serveur Overpass invalide (https://…/api/interpreter)." };
    const test = await testOsmConnection(endpoint);
    await supabaseAdmin()
      .from("integrations")
      .upsert({
        workspace_id: v.workspace.id,
        provider: "osm",
        access_token: null,
        account_label: "OpenStreetMap",
        connected_by: v.user_id,
        config: { endpoint, lastTest: { at: new Date().toISOString(), ...test }, last_error: null, last_ok_at: new Date().toISOString() },
      });
    revalidatePath("/reglages/integrations");
    return { ok: true, message: `OpenStreetMap répond · ${test.restaurants.toLocaleString("fr-FR")} restaurants trouvés dans la ${test.sampleZone} en ${(test.ms / 1000).toFixed(1)} s.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function saveGooglePlaces(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    const key = String(form.get("api_key") ?? "").trim();
    if (key.length < 20) return { error: "Clé API requise." };
    const test = await testGoogleKey(key).catch((e) => {
      throw new Error(`Google refuse la clé : ${msg(e)}`);
    });
    await supabaseAdmin()
      .from("integrations")
      .upsert({ workspace_id: v.workspace.id, provider: "google_places", access_token: key, account_label: "Google Places", connected_by: v.user_id, config: { testedAt: new Date().toISOString() } });
    revalidatePath("/reglages/integrations");
    return { ok: true, message: `Clé valide · exemple trouvé : ${test.sample}.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Ordre des sources d'une liste (JSON ["osm","serpapi",…]) ; vide = ordre du pays. */
function parseSourceOrder(raw: string): string[] | null {
  if (!raw) return null;
  try {
    const arr = JSON.parse(raw) as unknown;
    if (!Array.isArray(arr)) return null;
    const clean = [...new Set(arr.map(String))].filter((p) => p === "osm" || isDiscoveryProvider(p));
    return [...clean.filter((p) => p === "osm"), ...clean.filter((p) => p !== "osm")];
  } catch {
    return null;
  }
}

/** Connecteur Maps (SerpApi, Bright Data, GMaps Extractor, Octoparse, Crawl Brulee) : clé testée puis enregistrée. */
export async function saveMapsConnector(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    const id = String(form.get("connector") ?? "") as ConnectorId;
    if (!(id in CONNECTORS)) return { error: "Connecteur inconnu." };
    const key = String(form.get("api_key") ?? "").trim();
    if (key.length < 8) return { error: "Clé API requise." };
    const message = await testConnector(id, key).catch((e) => {
      throw new Error(`${CONNECTORS[id].label} refuse la clé : ${msg(e)}`);
    });
    // Le compteur du mois est conservé si on remplace la clé
    const { data: prev } = await supabaseAdmin().from("integrations").select("config").eq("workspace_id", v.workspace.id).eq("provider", id).maybeSingle();
    await supabaseAdmin()
      .from("integrations")
      .upsert({ workspace_id: v.workspace.id, provider: id, access_token: key, account_label: CONNECTORS[id].label, connected_by: v.user_id, config: { ...((prev?.config as object) ?? {}), testedAt: new Date().toISOString(), last_error: null } });
    revalidatePath("/reglages/integrations");
    return { ok: true, message };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Ordre des connecteurs de découverte pour un pays (les connecteurs absents de la liste ne servent pas pour ce pays). */
export async function saveMapsSourceOrder(country: string, order: string[]): Promise<Result> {
  try {
    const v = await admin();
    if (!isMapsCountry(country)) return { error: "Pays inconnu." };
    // "osm" en tête quand OpenStreetMap est utilisé pour ce pays, puis les connecteurs de découverte dans l'ordre
    const clean = [...(order.includes("osm") ? ["osm"] : []), ...([...new Set(order)].filter(isDiscoveryProvider) as DiscoveryProvider[])];
    const sb = supabaseAdmin();
    const { data } = await sb.from("maps_settings").select("source_order").eq("workspace_id", v.workspace.id).maybeSingle();
    const source_order = { ...((data?.source_order as Record<string, string[]>) ?? {}), [country]: clean };
    const { error } = await sb.from("maps_settings").upsert({ workspace_id: v.workspace.id, source_order, updated_at: new Date().toISOString() });
    if (error) return { error: error.message };
    revalidatePath("/reglages/integrations");
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function removeMapsSource(provider: "osm" | "google_places" | ConnectorId) {
  const v = await admin();
  await supabaseAdmin().from("integrations").delete().eq("workspace_id", v.workspace.id).eq("provider", provider);
  revalidatePath("/reglages/integrations");
}
