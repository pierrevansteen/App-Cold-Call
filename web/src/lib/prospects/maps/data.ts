import "server-only";
import { isDemo, supabaseAdmin, supabaseServer } from "../../supabase/server";
import type { MapsCountry } from "./zones";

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
  phone_source: "osm" | "website" | "google" | null;
  email_source: "osm" | "website" | null;
  enrich_status: "pending" | "done" | "failed" | "skipped";
  first_seen_at: string;
}

export const MAPS_PAGE_SIZE = 100;

export async function listMapsLists(wsId: string): Promise<MapsListRow[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("maps_lists").select("*").eq("workspace_id", wsId).order("created_at");
  return (data ?? []) as MapsListRow[];
}

export async function listMapsProspects(
  wsId: string,
  f: { listId?: string; status?: string; q?: string; order?: "asc" | "desc"; page?: number },
): Promise<{ rows: MapsProspect[]; count: number }> {
  if (isDemo) return { rows: [], count: 0 };
  const sb = await supabaseServer();
  let q = sb
    .from("maps_prospects")
    .select("id,name,category,phone,email,website,address,postcode,city,region,country,status,list_ids,phone_source,email_source,enrich_status,first_seen_at", { count: "exact" })
    .eq("workspace_id", wsId);
  if (f.listId) q = q.contains("list_ids", [f.listId]);
  if (f.status) q = q.eq("status", f.status);
  const s = f.q?.trim().replace(/[%,()*\\]/g, " ").trim();
  if (s) q = q.or(`name.ilike.%${s}%,city.ilike.%${s}%,phone.ilike.%${s}%,email.ilike.%${s}%`);
  const page = Math.max(1, f.page ?? 1);
  const { data, count } = await q
    .order("first_seen_at", { ascending: f.order === "asc" })
    .order("name")
    .range((page - 1) * MAPS_PAGE_SIZE, page * MAPS_PAGE_SIZE - 1);
  return { rows: (data ?? []) as MapsProspect[], count: count ?? 0 };
}

/** État des sources Maps pour les réglages (jamais la clé Google). */
export async function getMapsSourceStatus(wsId: string): Promise<{
  osm: { endpoint: string | null; lastTest: { at: string; restaurants: number; ms: number } | null } | null;
  google: boolean;
}> {
  if (isDemo) return { osm: null, google: false };
  const { data } = await supabaseAdmin().from("integrations").select("provider,config").eq("workspace_id", wsId).in("provider", ["osm", "google_places"]);
  const osm = data?.find((r) => r.provider === "osm");
  const cfg = (osm?.config ?? {}) as { endpoint?: string | null; lastTest?: { at: string; restaurants: number; ms: number } };
  return {
    osm: osm ? { endpoint: cfg.endpoint ?? null, lastTest: cfg.lastTest ?? null } : null,
    google: !!data?.some((r) => r.provider === "google_places"),
  };
}
