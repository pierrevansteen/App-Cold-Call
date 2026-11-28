import "server-only";
import { supabaseAdmin } from "../supabase/server";
import type { AnalysisResult } from "../analysis/schema";

const AUTH = "https://app.hubspot.com/oauth/authorize";
const TOKEN = "https://api.hubapi.com/oauth/v1/token";
const SCOPES = "crm.objects.contacts.read crm.objects.contacts.write crm.objects.notes.write oauth";

export const hubspotRedirect = () => `${process.env.NEXT_PUBLIC_APP_URL}/api/integrations/hubspot/callback`;

export function hubspotAuthUrl(state: string) {
  const p = new URLSearchParams({
    client_id: process.env.HUBSPOT_CLIENT_ID!,
    redirect_uri: hubspotRedirect(),
    scope: SCOPES,
    state,
  });
  return `${AUTH}?${p}`;
}

async function tokenRequest(body: Record<string, string>) {
  const res = await fetch(TOKEN, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({
      client_id: process.env.HUBSPOT_CLIENT_ID!,
      client_secret: process.env.HUBSPOT_CLIENT_SECRET!,
      redirect_uri: hubspotRedirect(),
      ...body,
    }),
  });
  if (!res.ok) throw new Error(`HubSpot OAuth ${res.status}: ${await res.text()}`);
  return (await res.json()) as { access_token: string; refresh_token: string; expires_in: number };
}

export async function hubspotExchangeCode(workspaceId: string, userId: string, code: string) {
  const t = await tokenRequest({ grant_type: "authorization_code", code });
  const info = await fetch(`https://api.hubapi.com/oauth/v1/access-tokens/${t.access_token}`).then((r) => r.json());
  await supabaseAdmin()
    .from("integrations")
    .upsert({
      workspace_id: workspaceId,
      provider: "hubspot",
      access_token: t.access_token,
      refresh_token: t.refresh_token,
      expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      account_label: info?.hub_domain ?? null,
      connected_by: userId,
    });
}

async function accessToken(workspaceId: string): Promise<string | null> {
  const db = supabaseAdmin();
  const { data } = await db.from("integrations").select("*").eq("workspace_id", workspaceId).eq("provider", "hubspot").single();
  if (!data) return null;
  if (new Date(data.expires_at).getTime() - 60_000 > Date.now()) return data.access_token;
  const t = await tokenRequest({ grant_type: "refresh_token", refresh_token: data.refresh_token });
  await db
    .from("integrations")
    .update({ access_token: t.access_token, refresh_token: t.refresh_token, expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString() })
    .eq("workspace_id", workspaceId)
    .eq("provider", "hubspot");
  return t.access_token;
}

export function noteBody(a: AnalysisResult, url: string) {
  const li = (xs: string[]) => xs.map((x) => `<li>${x}</li>`).join("");
  return `<p><strong>${a.title}</strong> — ${a.verdict_reason}</p>
<p><strong>L'essentiel</strong></p><ul>${li(a.key_points)}</ul>
<p><strong>Prochaines étapes</strong></p><ul>${li([...a.next_steps.rep, ...a.next_steps.prospect])}</ul>
<p><a href="${url}">Voir l'analyse dans FLUGIA</a></p>`;
}

/** Ajoute une note sur le contact HubSpot correspondant au prospect (recherche par nom). */
export async function syncCallToHubspot(callId: string) {
  const db = supabaseAdmin();
  const { data: call } = await db.from("calls").select("*").eq("id", callId).single();
  if (!call?.analysis) return;
  const token = await accessToken(call.workspace_id);
  if (!token) return;
  const h = { Authorization: `Bearer ${token}`, "Content-Type": "application/json" };

  let contactId: string | null = null;
  if (call.prospect_name) {
    const r = await fetch("https://api.hubapi.com/crm/v3/objects/contacts/search", {
      method: "POST",
      headers: h,
      body: JSON.stringify({ query: call.prospect_name, limit: 1 }),
    }).then((x) => x.json());
    contactId = r?.results?.[0]?.id ?? null;
  }

  const note = {
    properties: {
      hs_timestamp: new Date(call.started_at).toISOString(),
      hs_note_body: noteBody(call.analysis, `${process.env.NEXT_PUBLIC_APP_URL}/appels/${callId}`),
    },
    associations: contactId
      ? [{ to: { id: contactId }, types: [{ associationCategory: "HUBSPOT_DEFINED", associationTypeId: 202 }] }]
      : [],
  };
  const res = await fetch("https://api.hubapi.com/crm/v3/objects/notes", { method: "POST", headers: h, body: JSON.stringify(note) });
  if (!res.ok) throw new Error(`HubSpot note ${res.status}: ${await res.text()}`);
  await db.from("calls").update({ hubspot_synced_at: new Date().toISOString() }).eq("id", callId);
}
