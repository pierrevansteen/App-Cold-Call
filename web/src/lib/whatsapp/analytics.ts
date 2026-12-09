import "server-only";
import { isDemo, supabaseServer } from "@/lib/supabase/server";

/** Statistiques WhatsApp (Analytics › WhatsApp), calculées sur les numéros visibles par l'utilisateur. */

export type WaStats = {
  days: number;
  conversations: number;
  newConversations: number;
  inbound: number;
  outbound: { total: number; human: number; ai: number; automation: number; campaign: number };
  medianFirstResponseMin: number | null;
  answeredWithin1h: number | null; // part des messages reçus traités en moins d'une heure
  ai: { replies: number; handoffs: number; drafts: number; tokens: number };
  campaigns: { sent: number; read: number; replied: number; failed: number };
  optouts: number;
  failed: number;
};

type Msg = { conversation_id: string; direction: "in" | "out"; created_at: string; sent_by: string | null; ai_generated: boolean; automation_id: string | null; campaign_id: string | null; status: string };

/** Délai de réponse : pour chaque premier message reçu après un de nos messages (ou en début), temps jusqu'à notre réponse. */
export function responseDelays(msgs: Pick<Msg, "conversation_id" | "direction" | "created_at">[]): number[] {
  const byConv = new Map<string, typeof msgs>();
  for (const m of msgs) byConv.set(m.conversation_id, [...(byConv.get(m.conversation_id) ?? []), m]);
  const out: number[] = [];
  for (const list of byConv.values()) {
    list.sort((a, b) => a.created_at.localeCompare(b.created_at));
    let waitingSince: number | null = null;
    for (const m of list) {
      const t = new Date(m.created_at).getTime();
      if (m.direction === "in") waitingSince ??= t;
      else if (waitingSince !== null) {
        out.push((t - waitingSince) / 60000);
        waitingSince = null;
      }
    }
  }
  return out;
}

export function median(xs: number[]): number | null {
  if (!xs.length) return null;
  const s = [...xs].sort((a, b) => a - b);
  const m = Math.floor(s.length / 2);
  return s.length % 2 ? s[m] : (s[m - 1] + s[m]) / 2;
}

export async function getWaStats(wsId: string, days: number): Promise<WaStats | null> {
  if (isDemo) return null;
  const sb = await supabaseServer();
  const since = new Date(Date.now() - days * 86_400_000).toISOString();
  const [{ count: conversations }, { count: newConversations }, { data: msgs }, { data: usage }, { data: camps }, { count: optouts }] = await Promise.all([
    sb.from("wa_conversations").select("id", { count: "exact", head: true }).eq("workspace_id", wsId).gte("last_message_at", since),
    sb.from("wa_conversations").select("id", { count: "exact", head: true }).eq("workspace_id", wsId).gte("created_at", since),
    sb.from("wa_messages").select("conversation_id,direction,created_at,sent_by,ai_generated,automation_id,campaign_id,status").eq("workspace_id", wsId).gte("created_at", since).neq("kind", "reaction").order("created_at").limit(20000),
    sb.from("wa_ai_usage").select("mode,outcome,input_tokens,output_tokens").eq("workspace_id", wsId).gte("created_at", since).limit(20000),
    sb.from("wa_campaigns").select("sent,read,replied,failed").eq("workspace_id", wsId).gte("started_at", since),
    sb.from("wa_optouts").select("wa_id", { count: "exact", head: true }).eq("workspace_id", wsId).gte("created_at", since),
  ]);
  const m = (msgs ?? []) as Msg[];
  const outs = m.filter((x) => x.direction === "out" && x.status !== "failed");
  const delays = responseDelays(m.filter((x) => x.direction === "in" || !x.campaign_id));
  const u = usage ?? [];
  const c = camps ?? [];
  const sum = (k: "sent" | "read" | "replied" | "failed") => c.reduce((a, x) => a + (x[k] ?? 0), 0);
  return {
    days,
    conversations: conversations ?? 0,
    newConversations: newConversations ?? 0,
    inbound: m.filter((x) => x.direction === "in").length,
    outbound: {
      total: outs.length,
      human: outs.filter((x) => x.sent_by).length,
      ai: outs.filter((x) => x.ai_generated).length,
      automation: outs.filter((x) => x.automation_id).length,
      campaign: outs.filter((x) => x.campaign_id).length,
    },
    medianFirstResponseMin: median(delays),
    answeredWithin1h: delays.length ? delays.filter((d) => d <= 60).length / delays.length : null,
    ai: {
      replies: u.filter((x) => x.outcome === "replied").length,
      handoffs: u.filter((x) => x.outcome === "handoff").length,
      drafts: u.filter((x) => x.outcome === "drafted").length,
      tokens: u.reduce((a, x) => a + (x.input_tokens ?? 0) + (x.output_tokens ?? 0), 0),
    },
    campaigns: { sent: sum("sent"), read: sum("read"), replied: sum("replied"), failed: sum("failed") },
    optouts: optouts ?? 0,
    failed: m.filter((x) => x.direction === "out" && x.status === "failed").length,
  };
}
