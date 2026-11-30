import "server-only";
import { isDemo, supabaseAdmin, supabaseServer } from "./supabase/server";
import { EXAMPLE_CALLS } from "./demo/examples";
import { DEFAULT_AI_SETTINGS, normalizeCallTypes, type AiSettings, type Call, type Member, type NextStep, type Viewer } from "./types";
import type { FollowUpKit } from "./analysis/schema";

/**
 * Couche d'accès aux données. Sans variables Supabase, l'app tourne en « mode démo »
 * (données en mémoire), ce qui permet de la montrer et de la tester sans backend.
 */

type DemoState = { calls: Call[]; ai: AiSettings; members: Member[]; wsName: string };
const g = globalThis as unknown as { __flugiaDemo?: DemoState };
function demo(): DemoState {
  g.__flugiaDemo ??= {
    calls: structuredClone(EXAMPLE_CALLS),
    ai: { ...DEFAULT_AI_SETTINGS },
    wsName: "FLUGIA",
    members: [{ user_id: "demo-user", full_name: "Pierre van Steenberghe", email: "pierre@flugia.com", role: "owner" }],
  };
  return g.__flugiaDemo;
}

export async function getViewer(): Promise<Viewer | null> {
  if (isDemo) {
    const d = demo();
    return {
      user_id: "demo-user",
      full_name: d.members[0].full_name,
      email: d.members[0].email,
      role: "owner",
      workspace: { id: "demo", name: d.wsName, logo_url: null, plan: "trial", trial_calls_limit: 10, subscription_status: null },
      workspaces: [{ id: "demo", name: d.wsName }],
    };
  }
  const sb = await supabaseServer();
  const { data: auth } = await sb.auth.getUser();
  if (!auth.user) return null;
  const { data: memberships } = await sb
    .from("workspace_members")
    .select("role, workspaces(id,name,logo_url,plan,trial_calls_limit,subscription_status)")
    .eq("user_id", auth.user.id);
  if (!memberships?.length) return null;
  const { cookies } = await import("next/headers");
  const current = (await cookies()).get("ws")?.value;
  const m = memberships.find((x) => (x.workspaces as unknown as { id: string }).id === current) ?? memberships[0];
  const { data: profile } = await sb.from("profiles").select("full_name").eq("user_id", auth.user.id).single();
  return {
    user_id: auth.user.id,
    full_name: profile?.full_name ?? auth.user.email ?? "",
    email: auth.user.email ?? "",
    role: m.role,
    workspace: m.workspaces as unknown as Viewer["workspace"],
    workspaces: memberships.map((x) => {
      const w = x.workspaces as unknown as { id: string; name: string };
      return { id: w.id, name: w.name };
    }),
  };
}

const CALL_COLS =
  "id,workspace_id,title,prospect_name,prospect_company,platform,started_at,duration_sec,status,is_example,call_type,outcome,verdict,verdict_reason,talk_ratio_rep";

export async function listCalls(wsId: string): Promise<Call[]> {
  if (isDemo) return [...demo().calls].sort((a, b) => b.started_at.localeCompare(a.started_at));
  const sb = await supabaseServer();
  const { data } = await sb.from("calls").select(CALL_COLS).eq("workspace_id", wsId).order("started_at", { ascending: false });
  return (data ?? []) as Call[];
}

/** Appels analysés avec leur analyse complète, pour les analytics. */
export async function listAnalyzedCalls(wsId: string): Promise<Call[]> {
  if (isDemo) return demo().calls.filter((c) => c.analysis);
  const sb = await supabaseServer();
  const { data } = await sb.from("calls").select(`${CALL_COLS},analysis`).eq("workspace_id", wsId).eq("status", "ready");
  return (data ?? []) as Call[];
}

export async function getCall(id: string): Promise<Call | null> {
  if (isDemo) return demo().calls.find((c) => c.id === id) ?? null;
  const sb = await supabaseServer();
  const { data } = await sb.from("calls").select("*, next_steps(id,side,text,done,position)").eq("id", id).single();
  if (!data) return null;
  let audio_url: string | null = null;
  if (data.audio_path) {
    const { data: signed } = await sb.storage.from("recordings").createSignedUrl(data.audio_path, 3600);
    audio_url = signed?.signedUrl ?? null;
  }
  const steps = ((data.next_steps ?? []) as (NextStep & { position: number })[]).sort((a, b) => a.position - b.position);
  return { ...(data as Call), audio_url, next_steps: steps };
}

export async function setStepDone(stepId: string, done: boolean) {
  if (isDemo) {
    for (const c of demo().calls) for (const s of c.next_steps ?? []) if (s.id === stepId) s.done = done;
    return;
  }
  const sb = await supabaseServer();
  await sb.from("next_steps").update({ done }).eq("id", stepId);
}

export async function deleteCall(id: string) {
  if (isDemo) {
    demo().calls = demo().calls.filter((c) => c.id !== id);
    return;
  }
  const sb = await supabaseServer();
  const { data } = await sb.from("calls").select("audio_path").eq("id", id).single();
  if (data?.audio_path) await sb.storage.from("recordings").remove([data.audio_path]);
  await sb.from("calls").delete().eq("id", id);
}

export async function updateCallFields(id: string, fields: Partial<Pick<Call, "analysis" | "follow_up" | "verdict_reason" | "outcome" | "call_type">>) {
  if (isDemo) {
    const c = demo().calls.find((x) => x.id === id);
    if (c) Object.assign(c, fields);
    return;
  }
  const sb = await supabaseServer();
  await sb.from("calls").update(fields).eq("id", id);
}

export async function saveFollowUp(id: string, kit: FollowUpKit) {
  return updateCallFields(id, { follow_up: kit });
}

export async function getAiSettings(wsId: string): Promise<AiSettings> {
  if (isDemo) return demo().ai;
  const sb = await supabaseServer();
  const { data } = await sb.from("ai_settings").select("*").eq("workspace_id", wsId).single();
  const s = { ...DEFAULT_AI_SETTINGS, ...(data ?? {}) };
  return { ...s, call_types: normalizeCallTypes(s.call_types) };
}

export async function saveAiSettings(wsId: string, s: AiSettings) {
  if (isDemo) {
    demo().ai = s;
    return;
  }
  const sb = await supabaseServer();
  await sb.from("ai_settings").upsert({ workspace_id: wsId, ...s, updated_at: new Date().toISOString() });
}

export async function renameWorkspace(wsId: string, name: string) {
  if (isDemo) {
    demo().wsName = name;
    return;
  }
  const sb = await supabaseServer();
  await sb.from("workspaces").update({ name }).eq("id", wsId);
}

export async function listMembers(wsId: string): Promise<Member[]> {
  if (isDemo) return demo().members;
  const sb = await supabaseServer();
  const { data } = await sb.rpc("workspace_members_with_email", { ws: wsId });
  return (data ?? []) as Member[];
}

export async function createInvite(wsId: string, role: "admin" | "member"): Promise<string> {
  if (isDemo) return "demo-invitation";
  const sb = await supabaseServer();
  const { data, error } = await sb.from("invitations").insert({ workspace_id: wsId, role }).select("token").single();
  if (error) throw error;
  return data.token as string;
}

export async function usedCalls(wsId: string): Promise<number> {
  if (isDemo) return demo().calls.filter((c) => !c.is_example).length;
  const sb = await supabaseServer();
  const { count } = await sb.from("calls").select("id", { count: "exact", head: true }).eq("workspace_id", wsId).eq("is_example", false);
  return count ?? 0;
}

export async function listNotifications(): Promise<{ id: string; message: string; call_id: string | null; created_at: string }[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("notifications").select("id,message,call_id,created_at").is("read_at", null).order("created_at", { ascending: false }).limit(20);
  return data ?? [];
}

export async function getIntegrations(wsId: string): Promise<{ provider: string; account_label: string | null }[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("integrations").select("provider,account_label").eq("workspace_id", wsId);
  return data ?? [];
}

/** L'extension Chrome a-t-elle été connectée à ce compte (jeton délivré) ? */
export async function extensionStatus(userId: string, wsId: string): Promise<{ connected: boolean; lastUsed: string | null }> {
  if (isDemo) return { connected: false, lastUsed: null };
  const { data } = await supabaseAdmin()
    .from("extension_tokens")
    .select("created_at,last_used_at")
    .eq("user_id", userId)
    .eq("workspace_id", wsId)
    .order("created_at", { ascending: false })
    .limit(1);
  const t = data?.[0];
  return { connected: !!t, lastUsed: t?.last_used_at ?? null };
}
