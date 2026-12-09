import "server-only";
import { supabaseAdmin } from "@/lib/supabase/server";
import { decryptSecret } from "./crypto";
import { explainMetaError, sendTemplate, sendText } from "./meta";
import { isStatusForward, type InboundMessage, type StatusUpdate } from "./parse";
import { fillTemplate, firstName, isStopMessage, isWindowOpen, previewOf, type VarContext } from "./util";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { INDUSTRY_LABEL, STATUS_BY_KEY } from "@/lib/prospects/taxonomy";

/**
 * Cœur serveur de WhatsApp Business : numéros, conversations, messages entrants et sortants.
 * Toujours avec le client service (webhook, tâches planifiées) ; les actions utilisateur vérifient l'accès avant.
 */

export type Db = ReturnType<typeof supabaseAdmin>;

export class WaError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "WaError";
  }
}

export interface WaNumber {
  id: string;
  workspace_id: string;
  label: string;
  phone_number_id: string;
  waba_id: string;
  display_phone: string | null;
  verified_name: string | null;
  quality_rating: string | null;
  country: string | null;
  status: "active" | "error" | "disabled";
  last_error: string | null;
  ai_enabled: boolean;
  ai_instructions: string | null;
  ai_schedule: "always" | "outside_hours";
  ai_hours_start: number;
  ai_hours_end: number;
  ai_days: number[];
  ai_max_replies: number;
  ai_handoff_to: string | null;
  /** Dernier abonnement vérifié du compte WhatsApp à l'app Meta, et erreur de la dernière vérification. */
  subscribed_at: string | null;
  subscription_error: string | null;
}

export interface WaConversation {
  id: string;
  workspace_id: string;
  number_id: string;
  wa_id: string;
  profile_name: string | null;
  prospect_source: "recrutement" | "maps" | null;
  prospect_id: string | null;
  contact_id: string | null;
  assigned_to: string | null;
  status: "open" | "closed";
  unread_count: number;
  last_message_at: string | null;
  last_inbound_at: string | null;
  last_outbound_at: string | null;
  last_preview: string | null;
  last_direction: "in" | "out" | null;
  ai_paused: boolean;
  ai_reply_count: number;
  ai_handoff_reason: string | null;
  ai_handoff_at: string | null;
  created_at: string;
}

export const NUMBER_COLS =
  "id,workspace_id,label,phone_number_id,waba_id,display_phone,verified_name,quality_rating,country,status,last_error,ai_enabled,ai_instructions,ai_schedule,ai_hours_start,ai_hours_end,ai_days,ai_max_replies,ai_handoff_to,subscribed_at,subscription_error";

// ───────────── Numéros ─────────────

export async function numberWithToken(db: Db, numberId: string): Promise<{ number: WaNumber; token: string }> {
  const [{ data: number }, { data: secret }] = await Promise.all([
    db.from("wa_numbers").select(NUMBER_COLS).eq("id", numberId).maybeSingle(),
    db.from("wa_number_secrets").select("access_token_enc").eq("number_id", numberId).maybeSingle(),
  ]);
  if (!number) throw new WaError("Numéro WhatsApp introuvable.");
  if (!secret) throw new WaError("Jeton Meta manquant pour ce numéro : reconnectez-le dans Réglages › WhatsApp.");
  if (number.status === "disabled") throw new WaError("Ce numéro WhatsApp est désactivé.");
  return { number: number as WaNumber, token: decryptSecret(secret.access_token_enc) };
}

// ───────────── Conversations ─────────────

/** Conversation avec ce contact sur ce numéro (créée si besoin, puis rattachée au prospect dont c'est le numéro). */
export async function getOrCreateConversation(
  db: Db,
  args: { number: Pick<WaNumber, "id" | "workspace_id">; waId: string; profileName?: string | null; prospect?: { source: "recrutement" | "maps"; id: string; contactId?: string | null } },
): Promise<{ conversation: WaConversation; created: boolean }> {
  const { data: existing } = await db.from("wa_conversations").select("*").eq("number_id", args.number.id).eq("wa_id", args.waId).maybeSingle();
  if (existing) {
    const patch: Record<string, unknown> = {};
    if (args.profileName && args.profileName !== existing.profile_name) patch.profile_name = args.profileName;
    if (args.prospect && !existing.prospect_id) Object.assign(patch, { prospect_source: args.prospect.source, prospect_id: args.prospect.id, contact_id: args.prospect.contactId ?? null });
    if (Object.keys(patch).length) {
      await db.from("wa_conversations").update(patch).eq("id", existing.id);
      Object.assign(existing, patch);
    }
    return { conversation: existing as WaConversation, created: false };
  }
  let link = args.prospect ? { prospect_source: args.prospect.source, prospect_id: args.prospect.id, contact_id: args.prospect.contactId ?? null } : null;
  if (!link) {
    const { data: found } = await db.rpc("wa_find_prospect", { ws: args.number.workspace_id, digits: args.waId });
    const f = (found as { source: "recrutement" | "maps"; prospect_id: string; contact_id: string | null }[] | null)?.[0];
    if (f) link = { prospect_source: f.source, prospect_id: f.prospect_id, contact_id: f.contact_id };
  }
  const { data, error } = await db
    .from("wa_conversations")
    .upsert(
      { workspace_id: args.number.workspace_id, number_id: args.number.id, wa_id: args.waId, profile_name: args.profileName ?? null, ...(link ?? {}) },
      { onConflict: "number_id,wa_id", ignoreDuplicates: false },
    )
    .select("*")
    .single();
  if (error || !data) throw new WaError(`Conversation impossible à créer : ${error?.message ?? "inconnue"}`);
  return { conversation: data as WaConversation, created: true };
}

// ───────────── Messages entrants ─────────────

export type InboundResult = { conversation: WaConversation; messageId: string; firstContact: boolean; optedOut: boolean } | null;

/** Enregistre un message reçu (idempotent : Meta peut renvoyer le même message plusieurs fois). */
export async function recordInbound(db: Db, number: WaNumber, m: InboundMessage): Promise<InboundResult> {
  const { conversation, created } = await getOrCreateConversation(db, { number, waId: m.from, profileName: m.profileName });
  const { data: inserted, error } = await db
    .from("wa_messages")
    .upsert(
      {
        workspace_id: number.workspace_id,
        conversation_id: conversation.id,
        direction: "in",
        wamid: m.wamid,
        kind: m.kind,
        body: m.body,
        media_id: m.mediaId,
        media_mime: m.mediaMime,
        media_name: m.mediaName,
        status: "received",
        created_at: m.at,
      },
      { onConflict: "wamid", ignoreDuplicates: true },
    )
    .select("id");
  if (error) throw new WaError(error.message);
  if (!inserted?.length) return null; // déjà reçu

  const firstContact = created || !conversation.last_inbound_at;
  const isReaction = m.kind === "reaction";
  const patch: Record<string, unknown> = {
    last_inbound_at: m.at,
    status: "open",
  };
  if (!isReaction) {
    Object.assign(patch, { last_message_at: m.at, last_preview: previewOf(m.kind, m.body), last_direction: "in", unread_count: (conversation.unread_count ?? 0) + 1 });
  }
  const optedOut = m.kind === "text" && isStopMessage(m.body);
  if (optedOut) {
    patch.ai_paused = true;
    await db.from("wa_optouts").upsert({ workspace_id: number.workspace_id, wa_id: m.from, reason: m.body?.slice(0, 200) ?? "STOP" }, { onConflict: "workspace_id,wa_id" });
  }
  await db.from("wa_conversations").update(patch).eq("id", conversation.id);
  Object.assign(conversation, patch);

  // Réponse à une campagne : le destinataire passe en « a répondu »
  if (!isReaction) await markCampaignReply(db, number.workspace_id, m.from);

  return { conversation, messageId: inserted[0].id as string, firstContact, optedOut };
}

async function markCampaignReply(db: Db, workspaceId: string, waId: string) {
  const since = new Date(Date.now() - 30 * 86_400_000).toISOString();
  const { data } = await db
    .from("wa_campaign_recipients")
    .update({ status: "replied", updated_at: new Date().toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("wa_id", waId)
    .in("status", ["sent", "delivered", "read"])
    .gte("sent_at", since)
    .select("campaign_id");
  for (const c of new Set((data ?? []).map((r) => r.campaign_id as string))) await db.rpc("wa_campaign_refresh", { camp: c });
}

// ───────────── Statuts d'envoi ─────────────

const RECIPIENT_RANK: Record<string, number> = { pending: 0, skipped: 0, sent: 1, delivered: 2, read: 3, replied: 4, failed: 5 };

export async function applyStatus(db: Db, s: StatusUpdate) {
  const { data: msg } = await db.from("wa_messages").select("id,status,campaign_id").eq("wamid", s.wamid).maybeSingle();
  if (msg && isStatusForward(msg.status, s.status)) {
    await db.from("wa_messages").update({ status: s.status, status_at: s.at, error: s.error }).eq("id", msg.id);
  }
  const { data: rec } = await db.from("wa_campaign_recipients").select("id,status,campaign_id").eq("wamid", s.wamid).maybeSingle();
  if (rec && rec.status !== "replied" && (s.status === "failed" || (RECIPIENT_RANK[s.status] ?? 0) > (RECIPIENT_RANK[rec.status] ?? 0))) {
    await db.from("wa_campaign_recipients").update({ status: s.status, error: s.error, updated_at: new Date().toISOString() }).eq("id", rec.id);
    await db.rpc("wa_campaign_refresh", { camp: rec.campaign_id });
  }
}

// ───────────── Envoi ─────────────

export type OutboundArgs = {
  conversationId: string;
  userId?: string | null;
  aiGenerated?: boolean;
  automationId?: string | null;
  campaignId?: string | null;
} & (
  | { kind: "text"; text: string; replyTo?: string | null }
  | { kind: "template"; template: { name: string; language: string; body: string | null; header?: string | null }; params: string[] }
);

/**
 * Envoie un message sur une conversation et l'enregistre. Un message libre exige la fenêtre de 24 h ouverte ;
 * sinon il faut un modèle validé. En cas de refus de Meta, le message est gardé en « échec » et l'erreur expliquée.
 */
export async function sendOutbound(db: Db, a: OutboundArgs): Promise<{ id: string; wamid: string }> {
  const { data: conv } = await db.from("wa_conversations").select("*").eq("id", a.conversationId).maybeSingle();
  if (!conv) throw new WaError("Conversation introuvable.");
  if (a.kind === "text") {
    if (!a.text.trim()) throw new WaError("Message vide.");
    if (!isWindowOpen(conv.last_inbound_at)) throw new WaError("Le contact n'a pas écrit depuis plus de 24 h : WhatsApp n'autorise qu'un modèle validé. Choisissez « Envoyer un modèle ».");
  }
  const { number, token } = await numberWithToken(db, conv.number_id);
  const body = a.kind === "text" ? a.text.trim().slice(0, 4096) : [a.template.header ? fillTemplate(a.template.header, []) : null, fillTemplate(a.template.body, a.params)].filter(Boolean).join("\n\n");
  const base = {
    workspace_id: conv.workspace_id,
    conversation_id: conv.id,
    direction: "out",
    kind: a.kind,
    body,
    template_name: a.kind === "template" ? a.template.name : null,
    sent_by: a.userId ?? null,
    ai_generated: !!a.aiGenerated,
    ...(a.automationId ? { automation_id: a.automationId } : {}),
    ...(a.campaignId ? { campaign_id: a.campaignId } : {}),
  };
  let wamid: string;
  try {
    wamid =
      a.kind === "text"
        ? await sendText({ accessToken: token, phoneNumberId: number.phone_number_id, to: conv.wa_id, text: body, replyTo: a.replyTo ?? undefined })
        : await sendTemplate({ accessToken: token, phoneNumberId: number.phone_number_id, to: conv.wa_id, name: a.template.name, language: a.template.language, bodyParams: a.params });
  } catch (e) {
    const reason = explainMetaError(e);
    await db.from("wa_messages").insert({ ...base, status: "failed", error: reason, status_at: new Date().toISOString() });
    if (/jeton/i.test(reason)) await db.from("wa_numbers").update({ status: "error", last_error: reason }).eq("id", number.id);
    throw new WaError(reason);
  }
  const now = new Date().toISOString();
  const { data: row, error } = await db.from("wa_messages").insert({ ...base, wamid, status: "sent", status_at: now }).select("id").single();
  if (error) throw new WaError(error.message);
  await db
    .from("wa_conversations")
    .update({
      last_message_at: now,
      last_outbound_at: now,
      last_preview: previewOf(a.kind, body),
      last_direction: "out",
      status: "open",
      ...(a.userId ? { unread_count: 0 } : {}),
    })
    .eq("id", conv.id);
  if (number.status === "error") await db.from("wa_numbers").update({ status: "active", last_error: null }).eq("id", number.id);
  return { id: row.id as string, wamid };
}

// ───────────── Contexte prospect (variables, agent IA) ─────────────

export type ProspectContext = VarContext & { kind: "recrutement" | "maps" | null; status: string | null; statusKey: string | null; details: string[]; notes: string[] };

export async function prospectContext(db: Db, conv: Pick<WaConversation, "workspace_id" | "prospect_source" | "prospect_id" | "contact_id" | "profile_name">, sender?: string | null): Promise<ProspectContext> {
  const base: ProspectContext = { kind: null, status: null, statusKey: null, details: [], notes: [], prenom: firstName(conv.profile_name), nom: null, ville: null, categorie: null, expediteur: firstName(sender) };
  if (!conv.prospect_id || !conv.prospect_source) return base;
  const { data: notes } = await db
    .from("prospect_notes")
    .select("kind,label,comment")
    .eq("workspace_id", conv.workspace_id)
    .eq("prospect_id", conv.prospect_id)
    .order("created_at", { ascending: false })
    .limit(5);
  const noteLines = (notes ?? []).map((n) => [n.label, n.comment].filter(Boolean).join(" : ")).filter(Boolean);
  if (conv.prospect_source === "maps") {
    const { data: p } = await db.from("maps_prospects").select("name,category,city,status").eq("id", conv.prospect_id).maybeSingle();
    if (!p) return base;
    const cat = p.category ? (MAPS_CATEGORIES[p.category]?.label ?? p.category) : null;
    return { ...base, kind: "maps", nom: p.name, ville: p.city, categorie: cat, status: STATUS_BY_KEY[p.status]?.label ?? p.status, statusKey: p.status, details: [cat, p.city].filter(Boolean) as string[], notes: noteLines };
  }
  const [{ data: c }, { data: ct }] = await Promise.all([
    db.from("prospect_companies").select("name,industry,industry_label,city,status").eq("id", conv.prospect_id).maybeSingle(),
    conv.contact_id ? db.from("prospect_contacts").select("full_name,job_title").eq("id", conv.contact_id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!c) return base;
  const sector = c.industry_label ?? (c.industry ? INDUSTRY_LABEL[c.industry] : null);
  return {
    ...base,
    kind: "recrutement",
    prenom: firstName(ct?.full_name) ?? base.prenom,
    nom: c.name,
    ville: c.city,
    categorie: sector,
    status: STATUS_BY_KEY[c.status]?.label ?? c.status,
    statusKey: c.status,
    details: [ct ? `${ct.full_name}${ct.job_title ? `, ${ct.job_title}` : ""}` : null, sector, c.city].filter(Boolean) as string[],
    notes: noteLines,
  };
}

// ───────────── Notifications ─────────────

/** Qui prévenir pour une conversation : la personne attribuée, sinon les membres du numéro, sinon les admins. */
export async function conversationAudience(db: Db, conv: Pick<WaConversation, "assigned_to" | "number_id" | "workspace_id">): Promise<string[]> {
  if (conv.assigned_to) return [conv.assigned_to];
  const { data: members } = await db.from("wa_number_members").select("user_id").eq("number_id", conv.number_id);
  if (members?.length) return members.map((m) => m.user_id as string);
  const { data: admins } = await db.from("workspace_members").select("user_id").eq("workspace_id", conv.workspace_id).in("role", ["owner", "admin"]);
  return (admins ?? []).map((m) => m.user_id as string);
}

/** Notification (cloche) avec lien, pas plus d'une fois par heure pour le même message. */
export async function notifyUsers(db: Db, userIds: string[], message: string, link: string) {
  const since = new Date(Date.now() - 3_600_000).toISOString();
  for (const user_id of new Set(userIds)) {
    const { count } = await db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", user_id).eq("message", message).gte("created_at", since);
    if (!count) await db.from("notifications").insert({ user_id, message, link });
  }
}

export const conversationLink = (id: string) => `/whatsapp?c=${id}`;
