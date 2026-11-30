import "server-only";
import { supabaseAdmin } from "./supabase/server";

/**
 * Agendas connectés : Google Agenda et Microsoft 365 (Outlook).
 * Lecture seule. Les jetons sont stockés côté serveur (table calendar_accounts, sans accès client).
 */
export type Provider = "google" | "microsoft";

export interface CalEvent {
  id: string;
  provider: Provider;
  account: string;
  calendar: string;
  color: string | null;
  title: string;
  start: string; // ISO
  end: string;
  allDay: boolean;
  link: string | null;
  platform: "meet" | "teams" | "zoom" | null;
  attendees: number;
  location: string | null;
}

const APP = () => process.env.NEXT_PUBLIC_APP_URL!;
const redirect = (p: Provider) => `${APP()}/api/calendar/${p}/callback`;

const CFG = {
  google: {
    auth: "https://accounts.google.com/o/oauth2/v2/auth",
    token: "https://oauth2.googleapis.com/token",
    scope: "openid email https://www.googleapis.com/auth/calendar.readonly",
    id: () => process.env.GOOGLE_CLIENT_ID!,
    secret: () => process.env.GOOGLE_CLIENT_SECRET!,
  },
  microsoft: {
    auth: "https://login.microsoftonline.com/common/oauth2/v2.0/authorize",
    token: "https://login.microsoftonline.com/common/oauth2/v2.0/token",
    scope: "openid email offline_access User.Read Calendars.Read",
    id: () => process.env.MICROSOFT_CLIENT_ID!,
    secret: () => process.env.MICROSOFT_CLIENT_SECRET!,
  },
} as const;

export const calendarConfigured = (p: Provider) => !!(CFG[p].id() && CFG[p].secret());

export function calendarAuthUrl(p: Provider, state: string) {
  const c = CFG[p];
  const q = new URLSearchParams({
    client_id: c.id(),
    redirect_uri: redirect(p),
    response_type: "code",
    scope: c.scope,
    state,
    ...(p === "google" ? { access_type: "offline", prompt: "consent", include_granted_scopes: "true" } : { prompt: "select_account" }),
  });
  return `${c.auth}?${q}`;
}

async function token(p: Provider, body: Record<string, string>) {
  const c = CFG[p];
  const res = await fetch(c.token, {
    method: "POST",
    headers: { "Content-Type": "application/x-www-form-urlencoded" },
    body: new URLSearchParams({ client_id: c.id(), client_secret: c.secret(), redirect_uri: redirect(p), ...body }),
  });
  const json = await res.json();
  if (!res.ok) throw new Error(json.error_description ?? json.error ?? `OAuth ${res.status}`);
  return json as { access_token: string; refresh_token?: string; expires_in: number; id_token?: string };
}

function emailFromIdToken(idToken?: string): string | null {
  if (!idToken) return null;
  try {
    const payload = JSON.parse(Buffer.from(idToken.split(".")[1], "base64url").toString());
    return payload.email ?? payload.preferred_username ?? null;
  } catch {
    return null;
  }
}

export async function connectCalendar(p: Provider, userId: string, code: string) {
  const t = await token(p, { grant_type: "authorization_code", code });
  let email = emailFromIdToken(t.id_token);
  if (!email && p === "microsoft") {
    const me = await fetch("https://graph.microsoft.com/v1.0/me", { headers: { Authorization: `Bearer ${t.access_token}` } }).then((r) => r.json());
    email = me.mail ?? me.userPrincipalName ?? null;
  }
  await supabaseAdmin()
    .from("calendar_accounts")
    .upsert(
      {
        user_id: userId,
        provider: p,
        email: email ?? "agenda",
        access_token: t.access_token,
        ...(t.refresh_token ? { refresh_token: t.refresh_token } : {}),
        expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
      },
      { onConflict: "user_id,provider,email" },
    );
}

type Account = { id: string; provider: Provider; email: string; access_token: string; refresh_token: string | null; expires_at: string };

async function freshToken(a: Account): Promise<string> {
  if (new Date(a.expires_at).getTime() - 60_000 > Date.now()) return a.access_token;
  if (!a.refresh_token) throw new Error("Reconnexion nécessaire");
  const t = await token(a.provider, { grant_type: "refresh_token", refresh_token: a.refresh_token });
  await supabaseAdmin()
    .from("calendar_accounts")
    .update({
      access_token: t.access_token,
      ...(t.refresh_token ? { refresh_token: t.refresh_token } : {}),
      expires_at: new Date(Date.now() + t.expires_in * 1000).toISOString(),
    })
    .eq("id", a.id);
  return t.access_token;
}

export async function listCalendarAccounts(userId: string) {
  const { data } = await supabaseAdmin().from("calendar_accounts").select("id,provider,email").eq("user_id", userId).order("created_at");
  return (data ?? []) as { id: string; provider: Provider; email: string }[];
}

export async function disconnectCalendarAccount(userId: string, id: string) {
  await supabaseAdmin().from("calendar_accounts").delete().eq("id", id).eq("user_id", userId);
}

export function detectPlatform(...texts: (string | null | undefined)[]): { platform: CalEvent["platform"]; link: string | null } {
  const all = texts.filter(Boolean).join(" ");
  const m =
    all.match(/https:\/\/meet\.google\.com\/[a-z]{3}-[a-z]{4}-[a-z]{3}/i) ??
    all.match(/https:\/\/teams\.(microsoft|live)\.com\/[^\s"<>]+/i) ??
    all.match(/https:\/\/[\w.-]*zoom\.us\/(j|my|w)\/[^\s"<>]+/i);
  if (!m) return { platform: null, link: null };
  const link = m[0];
  const platform = /meet\.google/.test(link) ? "meet" : /teams\./.test(link) ? "teams" : "zoom";
  return { platform, link };
}

async function googleEvents(a: Account, from: Date, to: Date): Promise<CalEvent[]> {
  const tk = await freshToken(a);
  const h = { Authorization: `Bearer ${tk}` };
  const list = await fetch("https://www.googleapis.com/calendar/v3/users/me/calendarList?minAccessRole=reader", { headers: h }).then((r) => r.json());
  const cals = ((list.items ?? []) as { id: string; summary: string; backgroundColor?: string; selected?: boolean; primary?: boolean }[])
    .filter((c) => c.selected || c.primary)
    .slice(0, 10);
  const out: CalEvent[] = [];
  await Promise.all(
    cals.map(async (c) => {
      const q = new URLSearchParams({ timeMin: from.toISOString(), timeMax: to.toISOString(), singleEvents: "true", orderBy: "startTime", maxResults: "250" });
      const r = await fetch(`https://www.googleapis.com/calendar/v3/calendars/${encodeURIComponent(c.id)}/events?${q}`, { headers: h }).then((x) => x.json());
      for (const e of r.items ?? []) {
        if (e.status === "cancelled") continue;
        const me = (e.attendees ?? []).find((x: { self?: boolean }) => x.self);
        if (me?.responseStatus === "declined") continue;
        const video = (e.conferenceData?.entryPoints ?? []).find((p: { entryPointType: string }) => p.entryPointType === "video")?.uri;
        const d = detectPlatform(e.hangoutLink, video, e.location, e.description);
        out.push({
          id: `g:${c.id}:${e.id}`,
          provider: "google",
          account: a.email,
          calendar: c.primary ? "Principal" : c.summary,
          color: c.backgroundColor ?? null,
          title: e.summary ?? "(Sans titre)",
          start: e.start?.dateTime ?? `${e.start?.date}T00:00:00`,
          end: e.end?.dateTime ?? `${e.end?.date}T00:00:00`,
          allDay: !e.start?.dateTime,
          link: d.link,
          platform: d.platform,
          attendees: (e.attendees ?? []).length,
          location: e.location ?? null,
        });
      }
    }),
  );
  return out;
}

async function microsoftEvents(a: Account, from: Date, to: Date): Promise<CalEvent[]> {
  const tk = await freshToken(a);
  const h = { Authorization: `Bearer ${tk}`, Prefer: 'outlook.timezone="UTC"' };
  const cals = await fetch("https://graph.microsoft.com/v1.0/me/calendars?$top=10", { headers: h }).then((r) => r.json());
  const out: CalEvent[] = [];
  await Promise.all(
    ((cals.value ?? []) as { id: string; name: string; hexColor?: string; isDefaultCalendar?: boolean }[]).map(async (c) => {
      const q = new URLSearchParams({ startDateTime: from.toISOString(), endDateTime: to.toISOString(), $top: "250" });
      const r = await fetch(`https://graph.microsoft.com/v1.0/me/calendars/${c.id}/calendarView?${q}`, { headers: h }).then((x) => x.json());
      for (const e of r.value ?? []) {
        if (e.isCancelled || e.responseStatus?.response === "declined") continue;
        const d = detectPlatform(e.onlineMeeting?.joinUrl, e.onlineMeetingUrl, e.location?.displayName, e.bodyPreview);
        out.push({
          id: `m:${c.id}:${e.id}`,
          provider: "microsoft",
          account: a.email,
          calendar: c.isDefaultCalendar ? "Principal" : c.name,
          color: c.hexColor || null,
          title: e.subject ?? "(Sans titre)",
          start: `${e.start.dateTime.replace(/\.\d+$/, "")}Z`,
          end: `${e.end.dateTime.replace(/\.\d+$/, "")}Z`,
          allDay: !!e.isAllDay,
          link: d.link,
          platform: d.platform,
          attendees: (e.attendees ?? []).length,
          location: e.location?.displayName || null,
        });
      }
    }),
  );
  return out;
}

/** Événements de tous les agendas connectés de l'utilisateur, triés. Les erreurs par compte sont remontées. */
export async function listEvents(userId: string, from: Date, to: Date) {
  const { data } = await supabaseAdmin().from("calendar_accounts").select("*").eq("user_id", userId);
  const accounts = (data ?? []) as Account[];
  const errors: { email: string; error: string }[] = [];
  const results = await Promise.all(
    accounts.map((a) =>
      (a.provider === "google" ? googleEvents(a, from, to) : microsoftEvents(a, from, to)).catch((e) => {
        errors.push({ email: a.email, error: e instanceof Error ? e.message : String(e) });
        return [] as CalEvent[];
      }),
    ),
  );
  const events = results.flat().sort((x, y) => x.start.localeCompare(y.start));
  return { events, errors, accounts: accounts.length };
}
