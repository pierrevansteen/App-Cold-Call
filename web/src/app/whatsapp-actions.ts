"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { encryptSecret, hasEncryptionKey } from "@/lib/whatsapp/crypto";
import { explainMetaError, getPhoneNumber } from "@/lib/whatsapp/meta";
import { checkSubscription, resubscribe } from "@/lib/whatsapp/subscription";
import { numberWithToken, sendOutbound, WaError } from "@/lib/whatsapp/server";
import { draftReply } from "@/lib/whatsapp/agent/run";
import { isContactCountry } from "@/lib/prospects/maps/origins";
import { formatWaId } from "@/lib/whatsapp/util";

type Result = { ok?: boolean; error?: string; message?: string } | null;
const msg = (e: unknown) => (e instanceof WaError ? e.message : explainMetaError(e));

async function viewer() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  return v;
}
async function admin() {
  const v = await viewer();
  if (v.role === "member") throw new Error("Réservé aux administrateurs.");
  return v;
}

/** Conversation visible par l'utilisateur (RLS : numéros qui lui sont attribués). */
async function ownConversation(id: string) {
  const v = await viewer();
  const { data } = await (await supabaseServer()).from("wa_conversations").select("id,workspace_id,number_id,wa_id,profile_name,prospect_id").eq("id", id).eq("workspace_id", v.workspace.id).maybeSingle();
  if (!data) throw new WaError("Conversation introuvable ou non attribuée.");
  return { v, conv: data };
}

const refreshInbox = () => {
  revalidatePath("/whatsapp", "layout");
};

// ───────────── Numéros (Réglages › WhatsApp) ─────────────

export async function saveWaNumber(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    if (isDemo) return { error: "Indisponible en mode démo." };
    if (!hasEncryptionKey()) return { error: "Configuration serveur incomplète : la variable WHATSAPP_ENCRYPTION_KEY est manquante (voir README)." };
    const id = String(form.get("id") ?? "") || null;
    const label = String(form.get("label") ?? "").trim().slice(0, 80);
    const phoneNumberId = String(form.get("phone_number_id") ?? "").replace(/\D/g, "");
    const wabaId = String(form.get("waba_id") ?? "").replace(/\D/g, "");
    const token = String(form.get("token") ?? "").trim();
    const country = String(form.get("country") ?? "");
    const members = [...new Set(form.getAll("members").map(String))];
    if (!label) return { error: "Donnez un nom au numéro (ex. « FLUGIA Belgique »)." };
    if (phoneNumberId.length < 6 || wabaId.length < 6) return { error: "Indiquez le Phone Number ID et le WhatsApp Business Account ID (chiffres, dans le gestionnaire WhatsApp de Meta)." };
    if (!id && token.length < 20) return { error: "Collez le jeton d'accès permanent (utilisateur système Meta)." };

    const sb = await supabaseServer();
    const db = supabaseAdmin();
    let accessToken = token;
    if (!accessToken && id) accessToken = (await numberWithToken(db, id)).token;
    let info;
    try {
      info = await getPhoneNumber({ accessToken, phoneNumberId });
    } catch (e) {
      return { error: `Meta refuse la connexion : ${explainMetaError(e)}` };
    }
    const row = {
      workspace_id: v.workspace.id,
      label,
      phone_number_id: phoneNumberId,
      waba_id: wabaId,
      country: isContactCountry(country) ? country : null,
      display_phone: info.display_phone_number ?? null,
      verified_name: info.verified_name ?? null,
      quality_rating: info.quality_rating ?? null,
      status: "active",
      last_error: null,
    };
    let numberId = id;
    if (id) {
      const { error } = await sb.from("wa_numbers").update(row).eq("id", id).eq("workspace_id", v.workspace.id);
      if (error) return { error: error.message };
    } else {
      const { data, error } = await sb.from("wa_numbers").insert({ ...row, created_by: v.user_id }).select("id").single();
      if (error) return { error: error.code === "23505" ? "Ce numéro est déjà connecté (dans cet espace ou un autre)." : error.message };
      numberId = data.id;
    }
    if (token) await db.from("wa_number_secrets").upsert({ number_id: numberId, access_token_enc: encryptSecret(token), updated_at: new Date().toISOString() });
    await sb.from("wa_number_members").delete().eq("number_id", numberId!);
    if (members.length) await sb.from("wa_number_members").insert(members.map((user_id) => ({ number_id: numberId, user_id })));
    // Abonnement du compte WhatsApp à l'app (sans lui, aucun message reçu n'arrive), puis vérification
    const sub = await resubscribe(db, numberId!);
    revalidatePath("/reglages/whatsapp");
    refreshInbox();
    const label2 = `${info.display_phone_number ?? "Numéro"} connecté${info.verified_name ? ` (${info.verified_name})` : ""}.`;
    return sub.ok ? { ok: true, message: `${label2} ${sub.message}` } : { error: `${label2} Attention : ${sub.message}` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Vérifie (ou rétablit) l'abonnement du compte WhatsApp du numéro à l'app Meta. */
export async function checkWaSubscription(id: string, repair: boolean): Promise<Result> {
  try {
    const v = repair ? await admin() : await viewer();
    const { data } = await (await supabaseServer()).from("wa_numbers").select("id").eq("id", id).eq("workspace_id", v.workspace.id).maybeSingle();
    if (!data) return { error: "Numéro introuvable." };
    const r = repair ? await resubscribe(supabaseAdmin(), id) : await checkSubscription(supabaseAdmin(), id);
    revalidatePath("/reglages/whatsapp");
    return r.ok ? { ok: true, message: r.message } : { error: r.message };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function deleteWaNumber(id: string): Promise<Result> {
  const v = await admin();
  const { error } = await (await supabaseServer()).from("wa_numbers").delete().eq("id", id).eq("workspace_id", v.workspace.id);
  revalidatePath("/reglages/whatsapp");
  refreshInbox();
  return error ? { error: error.message } : { ok: true };
}

export async function setWaNumberDisabled(id: string, disabled: boolean): Promise<Result> {
  const v = await admin();
  const { error } = await (await supabaseServer()).from("wa_numbers").update({ status: disabled ? "disabled" : "active" }).eq("id", id).eq("workspace_id", v.workspace.id);
  revalidatePath("/reglages/whatsapp");
  return error ? { error: error.message } : { ok: true };
}

// ───────────── Agent IA (Réglages › WhatsApp) ─────────────

export async function saveAgentSettings(numberId: string, _prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    const int = (k: string, min: number, max: number, d: number) => {
      const n = Number(form.get(k));
      return Number.isFinite(n) ? Math.min(max, Math.max(min, Math.round(n))) : d;
    };
    const start = int("ai_hours_start", 0, 23, 9);
    const end = int("ai_hours_end", 1, 24, 18);
    if (end <= start) return { error: "L'heure de fin doit être après l'heure de début." };
    const days = [...new Set(form.getAll("ai_days").map(Number))].filter((d) => d >= 1 && d <= 7).sort();
    const handoff = String(form.get("ai_handoff_to") ?? "") || null;
    const { error } = await (await supabaseServer())
      .from("wa_numbers")
      .update({
        ai_enabled: form.get("ai_enabled") === "on",
        ai_instructions: String(form.get("ai_instructions") ?? "").trim().slice(0, 4000) || null,
        ai_schedule: form.get("ai_schedule") === "outside_hours" ? "outside_hours" : "always",
        ai_hours_start: start,
        ai_hours_end: end,
        ai_days: days,
        ai_max_replies: int("ai_max_replies", 1, 50, 6),
        ai_handoff_to: handoff,
      })
      .eq("id", numberId)
      .eq("workspace_id", v.workspace.id);
    if (error) return { error: error.message };
    revalidatePath("/reglages/whatsapp");
    return { ok: true, message: "Réglages de l'agent enregistrés." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function saveKnowledge(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    const id = String(form.get("id") ?? "") || null;
    const title = String(form.get("title") ?? "").trim().slice(0, 120);
    const content = String(form.get("content") ?? "").trim();
    const numberId = String(form.get("number_id") ?? "") || null;
    if (!title || !content) return { error: "Un titre et un contenu sont nécessaires." };
    if (content.length > 30000) return { error: "30 000 caractères maximum par document : découpez-le en plusieurs." };
    const sb = await supabaseServer();
    const row = { workspace_id: v.workspace.id, title, content, number_id: numberId, updated_by: v.user_id, updated_at: new Date().toISOString() };
    const { error } = id ? await sb.from("wa_knowledge").update(row).eq("id", id).eq("workspace_id", v.workspace.id) : await sb.from("wa_knowledge").insert(row);
    if (error) return { error: error.message };
    revalidatePath("/reglages/whatsapp");
    revalidatePath("/whatsapp/connaissances");
    return { ok: true, message: "Document enregistré." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function deleteKnowledge(id: string) {
  const v = await admin();
  await (await supabaseServer()).from("wa_knowledge").delete().eq("id", id).eq("workspace_id", v.workspace.id);
  revalidatePath("/reglages/whatsapp");
    revalidatePath("/whatsapp/connaissances");
}

// ───────────── Boîte de réception ─────────────

export async function sendWaText(conversationId: string, text: string): Promise<Result> {
  try {
    const { v } = await ownConversation(conversationId);
    if (!text.trim()) return { error: "Message vide." };
    await sendOutbound(supabaseAdmin(), { conversationId, kind: "text", text, userId: v.user_id });
    refreshInbox();
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function sendWaTemplate(conversationId: string, templateId: string, params: string[]): Promise<Result> {
  try {
    const { v, conv } = await ownConversation(conversationId);
    const { data: t } = await (await supabaseServer()).from("wa_templates").select("name,language,body,header,status,var_count,waba_id").eq("id", templateId).eq("workspace_id", v.workspace.id).maybeSingle();
    if (!t) return { error: "Modèle introuvable." };
    if (t.status !== "APPROVED") return { error: "Ce modèle n'est pas encore approuvé par Meta." };
    const { data: n } = await supabaseAdmin().from("wa_numbers").select("waba_id").eq("id", conv.number_id).single();
    if (n?.waba_id !== t.waba_id) return { error: "Ce modèle appartient à un autre compte WhatsApp Business que ce numéro." };
    const values = params.slice(0, t.var_count).map((p) => p.replace(/\s+/g, " ").trim().slice(0, 200));
    if (values.length < t.var_count || values.some((p) => !p)) return { error: `Remplissez les ${t.var_count} variable(s) du modèle.` };
    await sendOutbound(supabaseAdmin(), { conversationId, kind: "template", template: t, params: values, userId: v.user_id });
    refreshInbox();
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function suggestWaReply(conversationId: string): Promise<{ text?: string; error?: string }> {
  try {
    const { v } = await ownConversation(conversationId);
    return { text: await draftReply(supabaseAdmin(), conversationId, v.full_name || null) };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function markWaRead(conversationId: string) {
  const v = await viewer();
  await (await supabaseServer()).from("wa_conversations").update({ unread_count: 0 }).eq("id", conversationId).eq("workspace_id", v.workspace.id).gt("unread_count", 0);
  revalidatePath("/", "layout");
}

/** Reprendre la main (l'agent IA se tait) ou la lui rendre (compteur de réponses remis à zéro). */
export async function setWaAiPaused(conversationId: string, paused: boolean): Promise<Result> {
  const { v } = await ownConversation(conversationId);
  const patch = paused ? { ai_paused: true, ai_handoff_reason: `repris par ${v.full_name || v.email}`, ai_handoff_at: new Date().toISOString() } : { ai_paused: false, ai_reply_count: 0, ai_handoff_reason: null, ai_handoff_at: null };
  const { error } = await (await supabaseServer()).from("wa_conversations").update(patch).eq("id", conversationId);
  refreshInbox();
  return error ? { error: error.message } : { ok: true };
}

export async function assignWaConversation(conversationId: string, userId: string | null): Promise<Result> {
  await ownConversation(conversationId);
  const { error } = await (await supabaseServer()).from("wa_conversations").update({ assigned_to: userId || null }).eq("id", conversationId);
  refreshInbox();
  return error ? { error: error.message } : { ok: true };
}

export async function setWaConversationStatus(conversationId: string, status: "open" | "closed"): Promise<Result> {
  await ownConversation(conversationId);
  const { error } = await (await supabaseServer()).from("wa_conversations").update({ status, ...(status === "closed" ? { unread_count: 0 } : {}) }).eq("id", conversationId);
  refreshInbox();
  return error ? { error: error.message } : { ok: true };
}

/** Prospects dont le nom correspond (pour rattacher une conversation). */
export async function searchProspectsToLink(q: string): Promise<{ source: "recrutement" | "maps"; id: string; name: string; detail: string | null }[]> {
  const v = await viewer();
  const term = q.trim().replace(/[%,()\\]/g, " ");
  if (term.length < 2) return [];
  const sb = await supabaseServer();
  const [maps, rec] = await Promise.all([
    sb.from("maps_prospects").select("id,name,city").eq("workspace_id", v.workspace.id).ilike("name", `%${term}%`).limit(8),
    sb.from("prospect_companies").select("id,name,city").eq("workspace_id", v.workspace.id).ilike("name", `%${term}%`).limit(8),
  ]);
  return [
    ...(rec.data ?? []).map((p) => ({ source: "recrutement" as const, id: p.id, name: p.name, detail: ["Recrutement", p.city].filter(Boolean).join(" · ") })),
    ...(maps.data ?? []).map((p) => ({ source: "maps" as const, id: p.id, name: p.name, detail: ["Maps", p.city].filter(Boolean).join(" · ") })),
  ];
}

export async function linkWaConversation(conversationId: string, source: "recrutement" | "maps" | null, prospectId: string | null): Promise<Result> {
  const { v } = await ownConversation(conversationId);
  if (source && prospectId) {
    const table = source === "maps" ? "maps_prospects" : "prospect_companies";
    const { data } = await (await supabaseServer()).from(table).select("id").eq("id", prospectId).eq("workspace_id", v.workspace.id).maybeSingle();
    if (!data) return { error: "Prospect introuvable." };
  }
  const { error } = await (await supabaseServer())
    .from("wa_conversations")
    .update({ prospect_source: source && prospectId ? source : null, prospect_id: source && prospectId ? prospectId : null, contact_id: null })
    .eq("id", conversationId);
  refreshInbox();
  return error ? { error: error.message } : { ok: true };
}

/** Crée un prospect (onglet Maps, source « Autre prospection ») à partir d'un contact WhatsApp inconnu. */
export async function createProspectFromWa(conversationId: string, name: string): Promise<Result> {
  try {
    const { v, conv } = await ownConversation(conversationId);
    if (isDemo) return { error: "Indisponible en mode démo." };
    const label = name.trim().slice(0, 160) || conv.profile_name || formatWaId(conv.wa_id);
    const { data: n } = await supabaseAdmin().from("wa_numbers").select("country").eq("id", conv.number_id).single();
    const sb = await supabaseServer();
    const { data: p, error } = await sb
      .from("maps_prospects")
      .insert({
        workspace_id: v.workspace.id,
        list_ids: [],
        name: label,
        phone: `+${conv.wa_id}`,
        country: n?.country ?? null,
        status: "in_progress",
        origin: "autre",
        owner_id: v.user_id,
        enrich_status: "skipped",
        details: { manual: true, whatsapp: true },
      })
      .select("id")
      .single();
    if (error) return { error: error.message };
    await sb.from("wa_conversations").update({ prospect_source: "maps", prospect_id: p.id }).eq("id", conversationId);
    refreshInbox();
    revalidatePath("/prospects-maps");
    return { ok: true, message: `Prospect « ${label} » créé dans Prospects - Maps.` };
  } catch (e) {
    return { error: msg(e) };
  }
}
