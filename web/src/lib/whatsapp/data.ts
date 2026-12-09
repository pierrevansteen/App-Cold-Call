import "server-only";
import { isDemo, supabaseServer } from "@/lib/supabase/server";
import { STATUS_BY_KEY } from "@/lib/prospects/taxonomy";
import { NUMBER_COLS, type WaConversation, type WaNumber } from "./server";
import { TEMPLATE_COLS, type WaTemplate } from "./templates";
import type { Automation } from "./automations/rules";
import { onlyDigits } from "./util";

/** Lectures pour les pages WhatsApp (client de l'utilisateur : la RLS limite aux numéros qui lui sont attribués). */

export type ConversationRow = WaConversation & { number_label: string; prospect_name: string | null; prospect_status: string | null };
export type WaMessage = {
  id: string;
  direction: "in" | "out";
  kind: string;
  body: string | null;
  media_id: string | null;
  media_mime: string | null;
  media_name: string | null;
  template_name: string | null;
  status: string;
  error: string | null;
  sent_by: string | null;
  ai_generated: boolean;
  automation_id: string | null;
  campaign_id: string | null;
  created_at: string;
};
export type ConvFilter = "toutes" | "non-lues" | "ia" | "humain" | "moi";

export async function listNumbers(wsId: string): Promise<WaNumber[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("wa_numbers").select(NUMBER_COLS).eq("workspace_id", wsId).order("created_at");
  return (data ?? []) as WaNumber[];
}

/** Numéros avec leurs membres attribués (Réglages › WhatsApp). */
export async function listNumbersWithMembers(wsId: string): Promise<(WaNumber & { members: string[] })[]> {
  const numbers = await listNumbers(wsId);
  if (!numbers.length) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("wa_number_members").select("number_id,user_id").in("number_id", numbers.map((n) => n.id));
  return numbers.map((n) => ({ ...n, members: (data ?? []).filter((m) => m.number_id === n.id).map((m) => m.user_id as string) }));
}

/** Noms et statuts des prospects rattachés à des conversations. */
async function prospectNames(rows: Pick<WaConversation, "prospect_source" | "prospect_id">[]): Promise<Map<string, { name: string; status: string }>> {
  const sb = await supabaseServer();
  const ids = (src: string) => [...new Set(rows.filter((r) => r.prospect_source === src && r.prospect_id).map((r) => r.prospect_id as string))];
  const [maps, rec] = await Promise.all([
    ids("maps").length ? sb.from("maps_prospects").select("id,name,status").in("id", ids("maps")) : Promise.resolve({ data: [] }),
    ids("recrutement").length ? sb.from("prospect_companies").select("id,name,status").in("id", ids("recrutement")) : Promise.resolve({ data: [] }),
  ]);
  return new Map([...(maps.data ?? []), ...(rec.data ?? [])].map((p) => [p.id as string, { name: p.name as string, status: p.status as string }]));
}

export async function listConversations(wsId: string, userId: string, f: { number?: string; filter?: ConvFilter; q?: string }): Promise<ConversationRow[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  let q = sb.from("wa_conversations").select("*, wa_numbers(label)").eq("workspace_id", wsId).order("last_message_at", { ascending: false, nullsFirst: false }).limit(150);
  if (f.number) q = q.eq("number_id", f.number);
  if (f.filter === "non-lues") q = q.gt("unread_count", 0);
  if (f.filter === "ia") q = q.eq("ai_paused", false);
  if (f.filter === "humain") q = q.eq("ai_paused", true);
  if (f.filter === "moi") q = q.eq("assigned_to", userId);
  const term = f.q?.trim();
  if (term) {
    const digits = onlyDigits(term);
    const safe = term.replace(/[%,()]/g, " ");
    q = digits.length >= 4 ? q.or(`wa_id.ilike.%${digits}%,profile_name.ilike.%${safe}%`) : q.ilike("profile_name", `%${safe}%`);
  }
  const { data } = await q;
  const rows = (data ?? []) as (WaConversation & { wa_numbers: { label: string } | null })[];
  const names = await prospectNames(rows);
  return rows.map((r) => {
    const p = r.prospect_id ? names.get(r.prospect_id) : undefined;
    return { ...r, number_label: r.wa_numbers?.label ?? "", prospect_name: p?.name ?? null, prospect_status: p?.status ?? null };
  });
}

export async function getThread(id: string): Promise<{ conversation: ConversationRow; messages: WaMessage[] } | null> {
  if (isDemo) return null;
  const sb = await supabaseServer();
  const { data: c } = await sb.from("wa_conversations").select("*, wa_numbers(label)").eq("id", id).maybeSingle();
  if (!c) return null;
  const { data: msgs } = await sb
    .from("wa_messages")
    .select("id,direction,kind,body,media_id,media_mime,media_name,template_name,status,error,sent_by,ai_generated,automation_id,campaign_id,created_at")
    .eq("conversation_id", id)
    .order("created_at", { ascending: false })
    .limit(300);
  const names = await prospectNames([c]);
  const p = c.prospect_id ? names.get(c.prospect_id) : undefined;
  return {
    conversation: { ...(c as WaConversation), number_label: (c.wa_numbers as { label: string } | null)?.label ?? "", prospect_name: p?.name ?? null, prospect_status: p?.status ?? null },
    messages: ((msgs ?? []) as WaMessage[]).reverse(),
  };
}

/** Conversations WhatsApp d'un prospect (fiche prospect). */
export async function conversationsForProspect(wsId: string, source: "recrutement" | "maps", prospectId: string): Promise<ConversationRow[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("wa_conversations").select("*, wa_numbers(label)").eq("workspace_id", wsId).eq("prospect_source", source).eq("prospect_id", prospectId).order("last_message_at", { ascending: false, nullsFirst: false });
  return ((data ?? []) as (WaConversation & { wa_numbers: { label: string } | null })[]).map((r) => ({ ...r, number_label: r.wa_numbers?.label ?? "", prospect_name: null, prospect_status: null }));
}

export async function listTemplates(wsId: string, opts: { approvedOnly?: boolean; wabaId?: string } = {}): Promise<WaTemplate[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  let q = sb.from("wa_templates").select(TEMPLATE_COLS).eq("workspace_id", wsId).order("name");
  if (opts.approvedOnly) q = q.eq("status", "APPROVED");
  if (opts.wabaId) q = q.eq("waba_id", opts.wabaId);
  const { data } = await q;
  return (data ?? []) as WaTemplate[];
}

export type Campaign = {
  id: string;
  number_id: string;
  template_id: string | null;
  name: string;
  audience: { source: "maps" | "recrutement"; list_id?: string | null; statuses: string[]; country?: string | null; exclude_days: number };
  variables: { field: string; text?: string }[];
  status: "draft" | "sending" | "paused" | "done" | "cancelled";
  daily_limit: number;
  total: number;
  sent: number;
  delivered: number;
  read: number;
  replied: number;
  failed: number;
  skipped: number;
  started_at: string | null;
  finished_at: string | null;
  last_error: string | null;
  created_by: string | null;
  created_at: string;
  wa_numbers?: { label: string } | null;
  wa_templates?: { name: string; language: string; body: string | null; status: string } | null;
};

export async function listCampaigns(wsId: string): Promise<Campaign[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("wa_campaigns").select("*, wa_numbers(label), wa_templates(name,language,body,status)").eq("workspace_id", wsId).order("created_at", { ascending: false }).limit(100);
  return (data ?? []) as Campaign[];
}

export type CampaignRecipient = { id: string; prospect_source: string | null; prospect_id: string | null; wa_id: string; name: string | null; vars: string[]; status: string; error: string | null; sent_at: string | null };

export async function getCampaign(id: string): Promise<{ campaign: Campaign; recipients: CampaignRecipient[] } | null> {
  if (isDemo) return null;
  const sb = await supabaseServer();
  const { data: c } = await sb.from("wa_campaigns").select("*, wa_numbers(label), wa_templates(name,language,body,status)").eq("id", id).maybeSingle();
  if (!c) return null;
  const { data: r } = await sb.from("wa_campaign_recipients").select("id,prospect_source,prospect_id,wa_id,name,vars,status,error,sent_at").eq("campaign_id", id).order("sent_at", { ascending: false, nullsFirst: false }).limit(1000);
  return { campaign: c as Campaign, recipients: (r ?? []) as CampaignRecipient[] };
}

export async function listAutomations(wsId: string): Promise<Automation[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("wa_automations").select("*").eq("workspace_id", wsId).order("created_at");
  return (data ?? []) as Automation[];
}

export async function listKnowledge(wsId: string): Promise<{ id: string; number_id: string | null; title: string; content: string; updated_at: string }[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  // Textes saisis à la main seulement : les pages de sites et les documents sont listés par source
  const { data } = await sb.from("wa_knowledge").select("id,number_id,title,content,updated_at").eq("workspace_id", wsId).is("source_id", null).order("title");
  return data ?? [];
}

export type KnowledgeSource = {
  id: string;
  number_id: string | null;
  kind: "site" | "fichier";
  url: string | null;
  name: string;
  status: "pending" | "ready" | "error";
  pages: number;
  chars: number;
  last_synced_at: string | null;
  last_error: string | null;
};

export async function listKnowledgeSources(wsId: string): Promise<KnowledgeSource[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("wa_knowledge_sources").select("id,number_id,kind,url,name,status,pages,chars,last_synced_at,last_error").eq("workspace_id", wsId).order("created_at");
  return (data ?? []) as KnowledgeSource[];
}

/** Pages lues d'un site (titre et adresse), pour vérifier ce que l'agent connaît. */
export async function sourcePages(sourceId: string): Promise<{ title: string; url: string | null }[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("wa_knowledge").select("title,url").eq("source_id", sourceId).order("title").limit(100);
  return data ?? [];
}

/** Pour le menu : WhatsApp Business connecté (au moins un numéro accessible) et nombre de conversations non lues. */
export async function waSummary(wsId: string): Promise<{ enabled: boolean; unread: number }> {
  if (isDemo) return { enabled: false, unread: 0 };
  const sb = await supabaseServer();
  const { count: numbers } = await sb.from("wa_numbers").select("id", { count: "exact", head: true }).eq("workspace_id", wsId).neq("status", "disabled");
  if (!numbers) return { enabled: false, unread: 0 };
  const { count } = await sb.from("wa_conversations").select("id", { count: "exact", head: true }).eq("workspace_id", wsId).gt("unread_count", 0);
  return { enabled: true, unread: count ?? 0 };
}

export const statusLabel = (key: string | null) => (key ? (STATUS_BY_KEY[key]?.label ?? key) : null);
