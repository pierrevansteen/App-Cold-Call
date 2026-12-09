import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { contextBlock } from "@/lib/analysis/analyze";
import { DEFAULT_AI_SETTINGS, type AiSettings } from "@/lib/types";
import { markRead } from "../meta";
import {
  conversationAudience,
  conversationLink,
  notifyUsers,
  numberWithToken,
  prospectContext,
  sendOutbound,
  type Db,
  type WaConversation,
  type WaNumber,
} from "../server";
import { retrieve, type KnowledgeDoc } from "./knowledge";
import { buildAgentSystem, buildTranscript, parseAgentReply, type TranscriptLine } from "./prompt";
import { agentActiveNow } from "./schedule";
import { formatWaId, previewOf } from "../util";

/**
 * Agent IA WhatsApp (Claude). Appelé après chaque message reçu, quand aucune automatisation n'a déjà répondu.
 * Ne lève jamais d'erreur : un souci d'IA ne doit pas empêcher l'accusé de réception du webhook.
 * Logique de passage à un humain et de plafond de réponses reprise de wacrm (licence MIT).
 */

const MODEL = () => process.env.WHATSAPP_AI_MODEL || "claude-haiku-4-5";
const HISTORY = 20;

async function settingsFor(db: Db, workspaceId: string): Promise<{ settings: AiSettings; company: string }> {
  const [{ data: s }, { data: ws }] = await Promise.all([
    db.from("ai_settings").select("*").eq("workspace_id", workspaceId).maybeSingle(),
    db.from("workspaces").select("name").eq("id", workspaceId).maybeSingle(),
  ]);
  return { settings: { ...DEFAULT_AI_SETTINGS, ...(s ?? {}) } as AiSettings, company: ws?.name ?? "l'entreprise" };
}

async function history(db: Db, conversationId: string): Promise<{ lines: TranscriptLine[]; lastInboundWamid: string | null; lastDirection: "in" | "out" | null }> {
  const { data } = await db
    .from("wa_messages")
    .select("direction,kind,body,wamid,status,created_at")
    .eq("conversation_id", conversationId)
    .neq("kind", "reaction")
    .neq("status", "failed")
    .order("created_at", { ascending: false })
    .limit(HISTORY);
  const rows = (data ?? []).reverse();
  const lines = rows
    .map((m) => ({ from: m.direction === "in" ? "prospect" : "nous", text: m.kind === "text" || m.kind === "template" ? (m.body ?? "") : previewOf(m.kind, m.body), at: m.created_at }) as TranscriptLine)
    .filter((l) => l.text.trim());
  const lastIn = [...rows].reverse().find((m) => m.direction === "in");
  return { lines, lastInboundWamid: lastIn?.wamid ?? null, lastDirection: (rows.at(-1)?.direction as "in" | "out" | undefined) ?? null };
}

async function knowledgeFor(db: Db, number: Pick<WaNumber, "id" | "workspace_id">): Promise<KnowledgeDoc[]> {
  const { data } = await db.from("wa_knowledge").select("title,content,number_id").eq("workspace_id", number.workspace_id).limit(600);
  return (data ?? []).filter((d) => !d.number_id || d.number_id === number.id).map((d) => ({ title: d.title, content: d.content }));
}

async function generate(system: string, transcript: string): Promise<{ text: string; inputTokens: number; outputTokens: number }> {
  const client = new Anthropic();
  const msg = await client.messages.create({ model: MODEL(), max_tokens: 600, system, messages: [{ role: "user", content: transcript }] });
  const text = msg.content.map((b) => (b.type === "text" ? b.text : "")).join("").trim();
  return { text, inputTokens: msg.usage?.input_tokens ?? 0, outputTokens: msg.usage?.output_tokens ?? 0 };
}

async function prepare(db: Db, number: WaNumber, conv: WaConversation, mode: "auto" | "draft", senderName?: string | null) {
  const [{ settings, company }, hist, docs, prospect] = await Promise.all([settingsFor(db, conv.workspace_id), history(db, conv.id), knowledgeFor(db, number), prospectContext(db, conv)]);
  const lastQuestion = [...hist.lines].reverse().filter((l) => l.from === "prospect").slice(0, 2).map((l) => l.text).join(" ");
  const system = buildAgentSystem({
    mode,
    company,
    companyContext: contextBlock(settings),
    instructions: number.ai_instructions,
    prospect: prospect.kind ? { details: [prospect.nom, ...prospect.details].filter(Boolean) as string[], status: prospect.status, notes: prospect.notes } : null,
    knowledge: retrieve(lastQuestion, docs),
    senderName,
  });
  return { system, hist, transcript: buildTranscript(hist.lines) };
}

async function logUsage(db: Db, row: { workspace_id: string; number_id: string; conversation_id: string; mode: "auto" | "draft"; outcome: string; input_tokens?: number; output_tokens?: number }) {
  await db.from("wa_ai_usage").insert({ model: MODEL(), input_tokens: 0, output_tokens: 0, ...row });
}

/** Passe la conversation à un humain : l'IA se met en pause et l'équipe est prévenue. */
export async function handOff(db: Db, conv: WaConversation, number: WaNumber, reason: string) {
  const assign = !conv.assigned_to && number.ai_handoff_to ? { assigned_to: number.ai_handoff_to } : {};
  await db.from("wa_conversations").update({ ai_paused: true, ai_handoff_reason: reason.slice(0, 300), ai_handoff_at: new Date().toISOString(), ...assign }).eq("id", conv.id);
  const who = conv.profile_name || formatWaId(conv.wa_id);
  const audience = await conversationAudience(db, { ...conv, ...assign });
  await notifyUsers(db, number.ai_handoff_to ? [...audience, number.ai_handoff_to] : audience, `WhatsApp · L'agent IA vous passe la main avec ${who} : ${reason}`, conversationLink(conv.id));
}

export async function runAgent(db: Db, numberId: string, conversationId: string, inboundWamid: string): Promise<void> {
  try {
    if (!process.env.ANTHROPIC_API_KEY) return;
    const { number, token } = await numberWithToken(db, numberId);
    if (!number.ai_enabled || !agentActiveNow(number)) return;
    const { data: c } = await db.from("wa_conversations").select("*").eq("id", conversationId).maybeSingle();
    const conv = c as WaConversation | null;
    if (!conv || conv.ai_paused) return;
    const { data: opt } = await db.from("wa_optouts").select("wa_id").eq("workspace_id", conv.workspace_id).eq("wa_id", conv.wa_id).maybeSingle();
    if (opt) return;
    if (conv.ai_reply_count >= number.ai_max_replies) {
      await handOff(db, conv, number, `plafond de ${number.ai_max_replies} réponses automatiques atteint`);
      return;
    }

    await markRead({ accessToken: token, phoneNumberId: number.phone_number_id, messageId: inboundWamid, typing: true });
    const { system, hist, transcript } = await prepare(db, number, conv, "auto");
    if (hist.lastDirection !== "in" || !hist.lines.length) return;

    let out;
    try {
      out = await generate(system, transcript);
    } catch (e) {
      console.error("[whatsapp agent] Claude", e);
      await logUsage(db, { workspace_id: conv.workspace_id, number_id: number.id, conversation_id: conv.id, mode: "auto", outcome: "error" });
      return;
    }
    const reply = parseAgentReply(out.text);
    const usage = { workspace_id: conv.workspace_id, number_id: number.id, conversation_id: conv.id, mode: "auto" as const, input_tokens: out.inputTokens, output_tokens: out.outputTokens };
    if (reply.handoff) {
      await logUsage(db, { ...usage, outcome: "handoff" });
      await handOff(db, conv, number, reply.reason ?? "question hors de son périmètre");
      return;
    }
    // Un message plus récent est arrivé pendant la rédaction : c'est lui qui recevra la réponse.
    const fresh = await history(db, conv.id);
    if (fresh.lastInboundWamid !== inboundWamid || fresh.lastDirection !== "in") return;
    const { data: claimed } = await db.rpc("wa_claim_ai_slot", { conv: conv.id, max_replies: number.ai_max_replies });
    if (claimed !== true) return;
    await sendOutbound(db, { conversationId: conv.id, kind: "text", text: reply.text, aiGenerated: true });
    await logUsage(db, { ...usage, outcome: "replied" });
  } catch (e) {
    console.error("[whatsapp agent]", e);
  }
}

/** Proposition de réponse pour le commercial (bouton « Suggérer une réponse ») : rien n'est envoyé. */
export async function draftReply(db: Db, conversationId: string, senderName: string | null): Promise<string> {
  if (!process.env.ANTHROPIC_API_KEY) throw new Error("La clé de l'IA n'est pas configurée sur le serveur.");
  const { data: c } = await db.from("wa_conversations").select("*").eq("id", conversationId).maybeSingle();
  if (!c) throw new Error("Conversation introuvable.");
  const conv = c as WaConversation;
  const { data: n } = await db.from("wa_numbers").select("*").eq("id", conv.number_id).single();
  const number = n as WaNumber;
  const { system, hist, transcript } = await prepare(db, number, conv, "draft", senderName);
  if (!hist.lines.length) throw new Error("Pas encore de message dans cette conversation.");
  const out = await generate(system, transcript);
  await logUsage(db, { workspace_id: conv.workspace_id, number_id: number.id, conversation_id: conv.id, mode: "draft", outcome: "drafted", input_tokens: out.inputTokens, output_tokens: out.outputTokens });
  return parseAgentReply(out.text).text || out.text.replace(/\[\[[^\]]*\]\]/g, "").trim();
}
