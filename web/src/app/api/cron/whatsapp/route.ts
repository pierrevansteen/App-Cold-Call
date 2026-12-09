import { supabaseAdmin } from "@/lib/supabase/server";
import { notifyWorkspace } from "@/lib/notify";
import { runCampaigns } from "@/lib/whatsapp/campaigns";
import { runNoReplyAutomations } from "@/lib/whatsapp/automations/engine";
import { syncTemplates } from "@/lib/whatsapp/templates";
import { syncSiteSource } from "@/lib/whatsapp/agent/sources";
import { checkSubscription } from "@/lib/whatsapp/subscription";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/**
 * Tâche planifiée WhatsApp (vercel.json) :
 * 1. suite des campagnes en cours (dans la limite d'envois par 24 h de chacune) ;
 * 2. relances « pas de réponse » des automatisations ;
 * 3. statut des modèles en cours de validation chez Meta ;
 * 4. réception des messages (abonnement des comptes WhatsApp à l'app) : alerte si elle est bloquée ;
 * 5. relecture hebdomadaire des sites de la base de connaissances.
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
  const subscriptions: Record<string, boolean> = {};
  const { data: nums } = await db.from("wa_numbers").select("id,workspace_id,label,subscription_error").neq("status", "disabled");
  for (const n of nums ?? []) {
    if (Date.now() > end) break;
    const r = await checkSubscription(db, n.id);
    subscriptions[n.id] = r.ok;
    if (!r.ok && !n.subscription_error) await notifyWorkspace(n.workspace_id, `WhatsApp · ${n.label} : les messages reçus n'arrivent plus. Réglages › WhatsApp › Réabonner.`);
  }

  const weekAgo = new Date(Date.now() - 7 * 86_400_000).toISOString();
  const { data: sites } = await db.from("wa_knowledge_sources").select("id").eq("kind", "site").or(`last_synced_at.is.null,last_synced_at.lt.${weekAgo}`).limit(5);
  const knowledge: Record<string, unknown> = {};
  for (const s of sites ?? []) {
    if (Date.now() > end - 60_000) break;
    knowledge[s.id] = await syncSiteSource(db, s.id, Math.min(end, Date.now() + 90_000)).catch((e) => ({ error: String(e) }));
  }
  return Response.json({ campaigns, relances, templates, subscriptions, knowledge });
}
