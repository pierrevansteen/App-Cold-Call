import { supabaseAdmin } from "@/lib/supabase/server";
import { autoSourceWorkspace } from "@/lib/prospects/maps/engine";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Tâche planifiée Vercel (vercel.json, chaque nuit) : sourcing automatique des listes Maps.
 * Pour chaque espace, les listes actives sont traitées par ordre de priorité : recherche OpenStreetMap,
 * sites web, Google Places dans le quota gratuit, découverte des établissements absents d'OpenStreetMap,
 * jusqu'à ce que la liste soit « Completed » ; puis la suivante. Ce qui n'est pas fini reprend la nuit suivante.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Non autorisé", { status: 401 });
  const db = supabaseAdmin();
  const started = Date.now();
  const end = started + 285_000;

  const { data } = await db.from("maps_lists").select("workspace_id").eq("active", true);
  const workspaces = [...new Set((data ?? []).map((r) => r.workspace_id as string))];
  const out: Record<string, unknown> = {};
  for (const [i, ws] of workspaces.entries()) {
    // Temps restant partagé entre les espaces encore à traiter
    const share = (end - Date.now()) / (workspaces.length - i);
    if (share < 20_000) break;
    out[ws] = await autoSourceWorkspace(ws, { deadline: Date.now() + share }, db).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  }
  return Response.json(out);
}
