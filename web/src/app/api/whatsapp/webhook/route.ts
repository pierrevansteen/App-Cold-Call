import { after } from "next/server";
import { supabaseAdmin } from "@/lib/supabase/server";
import { parseWebhook } from "@/lib/whatsapp/parse";
import { sameToken, verifyMetaSignature } from "@/lib/whatsapp/signature";
import { applyStatus, conversationAudience, conversationLink, notifyUsers, NUMBER_COLS, recordInbound, type WaConversation, type WaNumber } from "@/lib/whatsapp/server";
import { runInboundAutomations } from "@/lib/whatsapp/automations/engine";
import { runAgent } from "@/lib/whatsapp/agent/run";
import { agentActiveNow } from "@/lib/whatsapp/agent/schedule";
import { formatWaId } from "@/lib/whatsapp/util";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/**
 * Webhook WhatsApp de Meta (URL à déclarer dans l'app Meta : https://<domaine>/api/whatsapp/webhook).
 * GET : vérification de l'URL (jeton WHATSAPP_VERIFY_TOKEN). POST : messages reçus et statuts d'envoi, signés par Meta.
 * On répond vite (Meta renvoie sinon) ; automatisations et agent IA tournent ensuite, en arrière-plan.
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const expected = process.env.WHATSAPP_VERIFY_TOKEN;
  const token = url.searchParams.get("hub.verify_token") ?? "";
  if (url.searchParams.get("hub.mode") === "subscribe" && expected && sameToken(token, expected)) {
    return new Response(url.searchParams.get("hub.challenge") ?? "", { status: 200, headers: { "Content-Type": "text/plain" } });
  }
  return new Response("Jeton de vérification invalide", { status: 403 });
}

export async function POST(req: Request) {
  const raw = await req.text();
  if (!verifyMetaSignature(raw, req.headers.get("x-hub-signature-256"))) return new Response("Signature invalide", { status: 401 });
  let body: unknown;
  try {
    body = JSON.parse(raw);
  } catch {
    return new Response("JSON invalide", { status: 400 });
  }
  const { messages, statuses } = parseWebhook(body);
  if (!messages.length && !statuses.length) return Response.json({ ok: true });

  const db = supabaseAdmin();
  const ids = [...new Set([...messages, ...statuses].map((x) => x.phoneNumberId))];
  const { data: rows } = await db.from("wa_numbers").select(NUMBER_COLS).in("phone_number_id", ids);
  const numbers = new Map(((rows ?? []) as WaNumber[]).map((n) => [n.phone_number_id, n]));

  for (const s of statuses) {
    if (!numbers.has(s.phoneNumberId)) continue;
    await applyStatus(db, s).catch((e) => console.error("[whatsapp webhook] statut", e));
  }

  const followUps: { number: WaNumber; conversation: WaConversation; wamid: string; text: string | null; firstContact: boolean; optedOut: boolean }[] = [];
  for (const m of messages.sort((a, b) => a.at.localeCompare(b.at))) {
    const number = numbers.get(m.phoneNumberId);
    if (!number || number.status === "disabled") continue;
    try {
      const r = await recordInbound(db, number, m);
      if (r && m.kind !== "reaction") followUps.push({ number, conversation: r.conversation, wamid: m.wamid, text: m.body, firstContact: r.firstContact, optedOut: r.optedOut });
    } catch (e) {
      console.error("[whatsapp webhook] message", e);
    }
  }

  if (followUps.length) {
    after(async () => {
      // Plusieurs messages d'affilée du même contact : on ne traite que le dernier
      const last = new Map<string, (typeof followUps)[number]>();
      for (const f of followUps) last.set(f.conversation.id, f);
      for (const f of last.values()) {
        const { replied } = f.optedOut ? { replied: false } : await runInboundAutomations(db, f.conversation, { wamid: f.wamid, text: f.text, firstContact: f.firstContact });
        const { data: fresh } = await db.from("wa_conversations").select("ai_paused,assigned_to,number_id,workspace_id").eq("id", f.conversation.id).single();
        const aiWillAnswer = !replied && !f.optedOut && f.number.ai_enabled && agentActiveNow(f.number) && !fresh?.ai_paused && !!process.env.ANTHROPIC_API_KEY;
        if (aiWillAnswer) await runAgent(db, f.number.id, f.conversation.id, f.wamid);
        else if (!replied) {
          const who = f.conversation.profile_name || formatWaId(f.conversation.wa_id);
          const what = f.optedOut ? `${who} s'est désinscrit (STOP)` : `Nouveau message de ${who}`;
          await notifyUsers(db, await conversationAudience(db, fresh ?? f.conversation), `WhatsApp · ${what}`, conversationLink(f.conversation.id));
        }
      }
    });
  }
  return Response.json({ ok: true });
}
