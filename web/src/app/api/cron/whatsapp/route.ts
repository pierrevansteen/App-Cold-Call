import { supabaseAdmin } from "@/lib/supabase/server";
import { runCampaigns } from "@/lib/whatsapp/campaigns";
import { runNoReplyAutomations } from "@/lib/whatsapp/automations/engine";
import { syncTemplates } from "@/lib/whatsapp/templates";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Tâche planifiée WhatsApp (vercel.json) :
 * 1. suite des campagnes en cours (dans la limite d'envois par 24 h de chacune) ;
 * 2. relances « pas de réponse » des automatisations ;
 * 3. statut des modèles en cours de validation chez Meta.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Non autorisé", { status: 401 });
  const db = supabaseAdmin();
  const end = Date.now() + 280_000;

  const campaigns = await runCampaigns(db, end - 90_000).catch((e) => ({ error: String(e) }));
  const relances = await runNoReplyAutomations(db, end - 30_000).catch((e) => ({ error: String(e) }));

  const { data: pending } = await db.from("wa_templates").select("workspace_id").in("status", ["PENDING", "IN_APPEAL"]);
  const templates: Record<string, unknown> = {};
  for (const ws of new Set((pending ?? []).map((t) => t.workspace_id as string))) {
    if (Date.now() > end) break;
    templates[ws] = await syncTemplates(db, ws).catch((e) => ({ error: String(e) }));
  }
  return Response.json({ campaigns, relances, templates });
}
