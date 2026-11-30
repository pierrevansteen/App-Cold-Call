"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { STATUSES } from "@/lib/prospects/taxonomy";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { isMapsCountry, zoneCodes } from "@/lib/prospects/maps/zones";
import { enrichPending, runMapsList, type MapsList } from "@/lib/prospects/maps/engine";
import { testOsmConnection } from "@/lib/prospects/maps/osm";
import { testGoogleKey } from "@/lib/prospects/maps/google";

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

/** Recherche puis enrichissement d'une liste, en arrière-plan (la page n'attend pas). */
function runInBackground(list: MapsList, googleBudget = 100) {
  after(async () => {
    const started = Date.now();
    try {
      await runMapsList(list);
    } catch (e) {
      await supabaseAdmin().from("maps_lists").update({ last_error: msg(e), last_run_at: new Date().toISOString() }).eq("id", list.id);
      return;
    }
    await enrichPending(list.workspace_id, { deadline: started + 270_000, googleBudget }).catch((e) => console.error("enrichPending", e));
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
  const { data, error } = id
    ? await sb.from("maps_lists").update(p.row).eq("id", id).eq("workspace_id", v.workspace.id).select("*").single()
    : await sb.from("maps_lists").insert({ ...p.row, workspace_id: v.workspace.id, created_by: v.user_id }).select("*").single();
  if (error || !data) return { error: error?.message ?? "Liste introuvable." };
  if (data.active) runInBackground(data as MapsList);
  refreshPaths();
  redirect("/reglages/listes?maps=ok");
}

/** « Actualiser » une liste (ou toutes les listes actives de l'espace). */
export async function refreshMapsLists(listId?: string): Promise<Result> {
  const v = await viewer();
  if (isDemo) return { error: "Indisponible en mode démo." };
  let q = (await supabaseServer()).from("maps_lists").select("*").eq("workspace_id", v.workspace.id).eq("active", true);
  if (listId) q = q.eq("id", listId);
  const { data: lists } = await q;
  if (!lists?.length) return { error: "Aucune liste Maps active." };
  after(async () => {
    const started = Date.now();
    for (const l of lists as MapsList[]) {
      if (Date.now() - started > 180_000) break;
      try {
        await runMapsList(l);
      } catch (e) {
        await supabaseAdmin().from("maps_lists").update({ last_error: msg(e), last_run_at: new Date().toISOString() }).eq("id", l.id);
      }
    }
    await enrichPending(v.workspace.id, { deadline: started + 270_000, googleBudget: 100 }).catch((e) => console.error("enrichPending", e));
  });
  return { ok: true };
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

export async function setMapsProspectStatus(id: string, status: string) {
  const v = await viewer();
  if (!STATUSES.some((s) => s.key === status)) return;
  await (await supabaseServer()).from("maps_prospects").update({ status }).eq("id", id).eq("workspace_id", v.workspace.id);
  revalidatePath("/prospects-maps");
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
        config: { endpoint, lastTest: { at: new Date().toISOString(), ...test } },
      });
    revalidatePath("/reglages/integrations");
    return { ok: true, message: `Connecté · ${test.restaurants.toLocaleString("fr-FR")} restaurants trouvés dans la ${test.sampleZone} en ${(test.ms / 1000).toFixed(1)} s.` };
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

export async function removeMapsSource(provider: "osm" | "google_places") {
  const v = await admin();
  await supabaseAdmin().from("integrations").delete().eq("workspace_id", v.workspace.id).eq("provider", provider);
  revalidatePath("/reglages/integrations");
}
