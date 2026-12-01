import { supabaseAdmin } from "@/lib/supabase/server";
import { discoverExhaustedLists, enrichPending, runMapsList, type MapsList } from "@/lib/prospects/maps/engine";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Tâche planifiée Vercel (vercel.json, chaque nuit) :
 * - relance les listes Maps actives dont la dernière recherche date de 7 jours ou plus (10 au maximum par nuit) ;
 * - complète ensuite les établissements sans téléphone ou e-mail (site web, puis Google Places) dans le temps restant ;
 * - enfin, pour les zones épuisées, cherche dans Google Places les établissements absents d'OpenStreetMap (quota gratuit).
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Non autorisé", { status: 401 });
  const db = supabaseAdmin();
  const started = Date.now();
  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();

  const { data: due } = await db
    .from("maps_lists")
    .select("*")
    .eq("active", true)
    .or(`last_run_at.is.null,last_run_at.lte.${weekAgo}`)
    .order("last_run_at", { ascending: true, nullsFirst: true })
    .limit(10);

  const workspaces = new Set<string>();
  const results: { id: string; created?: number; total?: number; error?: string }[] = [];
  for (const l of (due ?? []) as MapsList[]) {
    if (Date.now() - started > 150_000) break; // le reste passera la nuit suivante
    workspaces.add(l.workspace_id);
    try {
      results.push({ id: l.id, ...(await runMapsList(l, db)) });
    } catch (e) {
      const error = e instanceof Error ? e.message : String(e);
      await db.from("maps_lists").update({ last_error: error, last_run_at: new Date().toISOString() }).eq("id", l.id);
      results.push({ id: l.id, error });
    }
  }

  const { data: pending } = await db.from("maps_prospects").select("workspace_id").eq("enrich_status", "pending").limit(1000);
  for (const p of pending ?? []) workspaces.add(p.workspace_id);

  const { data: discoveryWs } = await db.from("maps_lists").select("workspace_id").eq("active", true).eq("google_discovery", true);
  for (const d of discoveryWs ?? []) workspaces.add(d.workspace_id);

  const enrich: { ws: string; enriched: number; discovered: number }[] = [];
  for (const ws of workspaces) {
    if (Date.now() - started > 260_000) break;
    const r = await enrichPending(ws, { deadline: started + 250_000 }, db);
    const d = await discoverExhaustedLists(ws, { deadline: started + 285_000 }, db);
    enrich.push({ ws, enriched: r.enriched, discovered: d.discovered });
  }
  return Response.json({ results, enrich });
}
