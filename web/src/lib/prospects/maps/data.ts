import "server-only";
import { isDemo, supabaseAdmin, supabaseServer } from "../../supabase/server";
import type { MapsCountry } from "./zones";
import type { MapsOrigin } from "./origins";
import { GOOGLE_MONTHLY_LIMIT } from "./engine";
import { CONNECTORS, isDiscoveryProvider, type ConnectorId } from "./connectors";

export interface MapsListRow {
  id: string;
  workspace_id: string;
  name: string;
  country: MapsCountry;
  regions: string[];
  cities: string[];
  categories: string[];
  enrich_website: boolean;
  enrich_google: boolean;
  google_discovery: boolean;
  active: boolean;
  last_run_at: string | null;
  last_run_new: number | null;
  last_run_total: number | null;
  last_error: string | null;
  created_at: string;
  priority: number;
  completed_at: string | null;
  last_discovery_at: string | null;
  source_order: string[] | null;
}

export interface MapsProspect {
  id: string;
  name: string;
  category: string | null;
  phone: string | null;
  email: string | null;
  website: string | null;
  address: string | null;
  postcode: string | null;
  city: string | null;
  region: string | null;
  country: string | null;
  status: string;
  list_ids: string[];
  phone_source: string | null;
  email_source: string | null;
  enrich_status: "pending" | "done" | "failed" | "skipped";
  first_seen_at: string;
  origin: MapsOrigin;
}

export const MAPS_PAGE_SIZE = 100;

export async function listMapsLists(wsId: string): Promise<MapsListRow[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("maps_lists").select("*").eq("workspace_id", wsId).order("priority").order("created_at");
  return (data ?? []) as MapsListRow[];
}

export type MapsFilters = { listId?: string; status?: string; q?: string; order?: "asc" | "desc"; email?: "avec" | "sans"; tel?: "avec" | "sans" | "mobile" | "fixe"; origin?: MapsOrigin };
const COLS = "id,name,category,phone,email,website,address,postcode,city,region,country,status,list_ids,phone_source,email_source,enrich_status,first_seen_at,origin";

/** Requête filtrée commune à la liste et au Kanban (synchrone : la requête ne part qu'à l'await final). */
function filtered(sb: Awaited<ReturnType<typeof supabaseServer>>, wsId: string, f: MapsFilters, withCount: boolean) {
  let q = sb.from("maps_prospects").select(COLS, withCount ? { count: "exact" } : undefined).eq("workspace_id", wsId);
  if (f.listId) q = q.contains("list_ids", [f.listId]);
  if (f.status) q = q.eq("status", f.status);
  if (f.origin) q = q.eq("origin", f.origin);
  if (f.email) q = f.email === "avec" ? q.not("email", "is", null) : q.is("email", null);
  if (f.tel === "mobile" || f.tel === "fixe") q = q.eq("phone_type", f.tel); // calculé par la base (fonction phone_kind)
  else if (f.tel) q = f.tel === "avec" ? q.not("phone", "is", null) : q.is("phone", null);
  const s = f.q?.trim().replace(/[%,()*\\]/g, " ").trim();
  if (s) q = q.or(`name.ilike.%${s}%,city.ilike.%${s}%,phone.ilike.%${s}%,email.ilike.%${s}%`);
  return q;
}

/** Kanban : pour chaque statut, le nombre d'établissements et les `perColumn` plus récents (mêmes filtres que la liste). */
export async function listMapsKanban(wsId: string, f: MapsFilters, statuses: string[], perColumn: number): Promise<{ rows: MapsProspect[]; counts: Record<string, number> }> {
  if (isDemo) return { rows: [], counts: {} };
  const sb = await supabaseServer();
  const rows: MapsProspect[] = [];
  const counts: Record<string, number> = {};
  await Promise.all(
    statuses.map(async (st) => {
      const { data, count } = await filtered(sb, wsId, { ...f, status: st }, true).order("first_seen_at", { ascending: f.order === "asc" }).order("name").limit(perColumn);
      rows.push(...((data ?? []) as MapsProspect[]));
      counts[st] = count ?? 0;
    }),
  );
  return { rows, counts };
}

/** Avancement de chaque liste : établissements trouvés et encore en attente d'enrichissement. */
export async function mapsListProgress(wsId: string, ids: string[]): Promise<Record<string, { total: number; pending: number; withPhone: number }>> {
  if (isDemo || !ids.length) return {};
  const sb = await supabaseServer();
  const out: Record<string, { total: number; pending: number; withPhone: number }> = {};
  await Promise.all(
    ids.map(async (id) => {
      const base = () => sb.from("maps_prospects").select("id", { count: "exact", head: true }).eq("workspace_id", wsId).contains("list_ids", [id]);
      const [t, p, ph] = await Promise.all([base(), base().eq("enrich_status", "pending"), base().not("phone", "is", null)]);
      out[id] = { total: t.count ?? 0, pending: p.count ?? 0, withPhone: ph.count ?? 0 };
    }),
  );
  return out;
}

export async function listMapsProspects(
  wsId: string,
  f: MapsFilters & { page?: number },
): Promise<{ rows: MapsProspect[]; count: number }> {
  if (isDemo) return { rows: [], count: 0 };
  const q = filtered(await supabaseServer(), wsId, f, true);
  const page = Math.max(1, f.page ?? 1);
  const { data, count } = await q
    .order("first_seen_at", { ascending: f.order === "asc" })
    .order("name")
    .range((page - 1) * MAPS_PAGE_SIZE, page * MAPS_PAGE_SIZE - 1);
  return { rows: (data ?? []) as MapsProspect[], count: count ?? 0 };
}

export interface MapsSourceStatus {
  osm: { endpoint: string | null; lastTest: { at: string; restaurants: number; ms: number } | null; lastError: string | null; lastErrorAt: string | null; lastOkAt: string | null };
  google: { connected: boolean; used: number; limit: number; lastError: string | null; lastErrorAt: string | null } | null;
  connectors: Record<ConnectorId, { used: number; limit: number; lastError: string | null; lastErrorAt: string | null; lastOkAt: string | null } | null>;
  /** Ordre des connecteurs de découverte par pays (ordre par défaut si non réglé). */
  order: Record<string, string[]>; // "osm" en tête si OpenStreetMap est utilisé, puis les connecteurs

}

/** État des sources Maps pour les réglages (jamais la clé Google). OpenStreetMap est toujours actif. */
export async function getMapsSourceStatus(wsId: string): Promise<MapsSourceStatus> {
  const emptyOsm = { endpoint: null, lastTest: null, lastError: null, lastErrorAt: null, lastOkAt: null };
  const ids = Object.keys(CONNECTORS) as ConnectorId[];
  const none = Object.fromEntries(ids.map((id) => [id, null])) as MapsSourceStatus["connectors"];
  if (isDemo) return { osm: emptyOsm, google: null, connectors: none, order: {} };
  const [{ data }, { data: settings }] = await Promise.all([
    supabaseAdmin().from("integrations").select("provider,config").eq("workspace_id", wsId).in("provider", ["osm", "google_places", ...ids]),
    supabaseAdmin().from("maps_settings").select("source_order").eq("workspace_id", wsId).maybeSingle(),
  ]);
  const thisMonth = new Date().toISOString().slice(0, 7);
  type Cfg = { endpoint?: string | null; lastTest?: MapsSourceStatus["osm"]["lastTest"]; last_error?: string | null; last_error_at?: string; last_ok_at?: string; usage?: { month?: string; calls?: number } };
  const osm = (data?.find((r) => r.provider === "osm")?.config ?? null) as Cfg | null;
  const g = data?.find((r) => r.provider === "google_places");
  const gc = (g?.config ?? {}) as Cfg;
  return {
    osm: { endpoint: osm?.endpoint ?? null, lastTest: osm?.lastTest ?? null, lastError: osm?.last_error ?? null, lastErrorAt: osm?.last_error_at ?? null, lastOkAt: osm?.last_ok_at ?? null },
    google: g
      ? { connected: true, used: gc.usage?.month === thisMonth ? (gc.usage.calls ?? 0) : 0, limit: GOOGLE_MONTHLY_LIMIT, lastError: gc.last_error ?? null, lastErrorAt: gc.last_error_at ?? null }
      : null,
    connectors: Object.fromEntries(
      ids.map((id) => {
        const row = data?.find((r) => r.provider === id);
        if (!row) return [id, null];
        const c = (row.config ?? {}) as Cfg;
        return [id, { used: c.usage?.month === thisMonth ? (c.usage.calls ?? 0) : 0, limit: CONNECTORS[id].monthly, lastError: c.last_error ?? null, lastErrorAt: c.last_error_at ?? null, lastOkAt: c.last_ok_at ?? null }];
      }),
    ) as MapsSourceStatus["connectors"],
    order: Object.fromEntries(
      Object.entries((settings?.source_order ?? {}) as Record<string, string[]>).map(([k, v]) => [k, v.filter((p) => p === "osm" || isDiscoveryProvider(p))]),
    ),
  };
}
