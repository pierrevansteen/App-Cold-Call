import "server-only";
import { phoneKind } from "../phone";
import { isDemo, supabaseServer } from "../supabase/server";
import type { Watchlist } from "./filter";

export interface ProspectCompany {
  id: string;
  name: string;
  domain: string | null;
  website: string | null;
  industry: string | null;
  industry_label: string | null;
  size: string | null;
  country: string | null;
  city: string | null;
  is_agency: boolean;
  status: string;
  last_offer_at: string | null;
  odoo_partner_id: number | null;
  odoo_lead_id: number | null;
  odoo_synced_at: string | null;
}

export interface JobOffer {
  id: string;
  company_id: string;
  watchlist_ids: string[];
  source: "france_travail" | "adzuna" | "jooble";
  title: string;
  description: string | null;
  url: string | null;
  location: string | null;
  country: string | null;
  language: string | null;
  flugia_roles: string[];
  contract: string | null;
  published_at: string | null;
  created_at: string;
  approach?: string | null;
}

export interface ProspectContact {
  id: string;
  company_id: string;
  full_name: string;
  job_title: string | null;
  email: string | null;
  phone: string | null;
  mobile: string | null;
  linkedin_url: string | null;
  source: "lusha" | "france_travail" | "manuel";
  revealed: boolean;
  odoo_partner_id: number | null;
}

export interface ProspectActivity {
  id: string;
  company_id: string;
  contact_id: string | null;
  user_id: string | null;
  kind: string;
  body: string | null;
  happened_at: string;
  odoo_synced_at: string | null;
}

export async function listWatchlists(wsId: string): Promise<Watchlist[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb.from("prospect_watchlists").select("*").eq("workspace_id", wsId).order("created_at");
  return (data ?? []) as Watchlist[];
}

export interface ProspectRow {
  company: ProspectCompany;
  offers: JobOffer[];
  contacts: number;
  lastActivity: { kind: string; happened_at: string } | null;
}

/** Entreprises ayant publié une offre correspondante depuis `since`, la plus récente d'abord. */
export async function listProspects(
  wsId: string,
  opts: { since: Date; watchlistId?: string; status?: string; q?: string },
): Promise<ProspectRow[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  let query = sb
    .from("job_offers")
    .select("id,company_id,watchlist_ids,source,title,url,location,country,language,flugia_roles,contract,published_at,created_at")
    .eq("workspace_id", wsId)
    .gte("created_at", opts.since.toISOString())
    .order("published_at", { ascending: false })
    .limit(1500);
  if (opts.watchlistId) query = query.contains("watchlist_ids", [opts.watchlistId]);
  const { data: offers } = await query;
  const byCompany = new Map<string, JobOffer[]>();
  for (const o of (offers ?? []) as JobOffer[]) byCompany.set(o.company_id, [...(byCompany.get(o.company_id) ?? []), o]);
  const ids = [...byCompany.keys()];
  if (!ids.length) return [];

  const companies: ProspectCompany[] = [];
  const contactCount = new Map<string, number>();
  const lastAct = new Map<string, { kind: string; happened_at: string }>();
  for (let i = 0; i < ids.length; i += 200) {
    const slice = ids.slice(i, i + 200);
    const [{ data: cos }, { data: cts }, { data: acts }] = await Promise.all([
      sb.from("prospect_companies").select("*").in("id", slice),
      sb.from("prospect_contacts").select("company_id").in("company_id", slice),
      sb.from("prospect_activities").select("company_id,kind,happened_at").in("company_id", slice).order("happened_at", { ascending: false }),
    ]);
    companies.push(...((cos ?? []) as ProspectCompany[]));
    for (const c of cts ?? []) contactCount.set(c.company_id, (contactCount.get(c.company_id) ?? 0) + 1);
    for (const a of acts ?? []) if (!lastAct.has(a.company_id)) lastAct.set(a.company_id, { kind: a.kind, happened_at: a.happened_at });
  }

  const needle = opts.q?.trim().toLowerCase();
  return companies
    .filter((c) => (opts.status ? c.status === opts.status : c.status !== "ignored"))
    .map((c) => ({ company: c, offers: byCompany.get(c.id) ?? [], contacts: contactCount.get(c.id) ?? 0, lastActivity: lastAct.get(c.id) ?? null }))
    .filter((r) => !needle || r.company.name.toLowerCase().includes(needle) || r.offers.some((o) => o.title.toLowerCase().includes(needle)))
    .sort((a, b) => (b.offers[0]?.published_at ?? b.offers[0]?.created_at ?? "").localeCompare(a.offers[0]?.published_at ?? a.offers[0]?.created_at ?? ""));
}

export interface OfferRow {
  offer: JobOffer;
  company: ProspectCompany;
  contacts: ProspectContact[];
}

/** Liste « à appeler » : une ligne par offre, avec l'entreprise, son statut et ses contacts. */
export async function listOfferRows(
  wsId: string,
  opts: { watchlistId?: string; status?: string; q?: string; order?: "asc" | "desc"; email?: Presence; tel?: PhoneFilter } = {},
): Promise<OfferRow[]> {
  if (isDemo) return [];
  const sb = await supabaseServer();
  const asc = opts.order === "asc";
  let query = sb
    .from("job_offers")
    .select("id,company_id,watchlist_ids,source,title,url,location,country,language,flugia_roles,contract,published_at,created_at,approach")
    .eq("workspace_id", wsId)
    .order("published_at", { ascending: asc, nullsFirst: false })
    .order("created_at", { ascending: asc })
    .limit(600);
  if (opts.watchlistId) query = query.contains("watchlist_ids", [opts.watchlistId]);
  const { data: offerData } = await query;
  const offers = (offerData ?? []) as JobOffer[];
  const ids = [...new Set(offers.map((o) => o.company_id))];
  if (!ids.length) return [];

  const companies = new Map<string, ProspectCompany>();
  const contacts = new Map<string, ProspectContact[]>();
  for (let i = 0; i < ids.length; i += 200) {
    const slice = ids.slice(i, i + 200);
    const [{ data: cos }, { data: cts }] = await Promise.all([
      sb.from("prospect_companies").select("*").in("id", slice),
      sb.from("prospect_contacts").select("*").in("company_id", slice).order("created_at"),
    ]);
    for (const c of (cos ?? []) as ProspectCompany[]) companies.set(c.id, c);
    for (const c of (cts ?? []) as ProspectContact[]) contacts.set(c.company_id, [...(contacts.get(c.company_id) ?? []), c]);
  }

  const needle = opts.q?.trim().toLowerCase();
  return offers
    .map((offer) => ({ offer, company: companies.get(offer.company_id)!, contacts: contacts.get(offer.company_id) ?? [] }))
    .filter((r) => r.company)
    .filter((r) => !opts.status || r.company.status === opts.status)
    .filter((r) => !needle || r.company.name.toLowerCase().includes(needle) || r.offer.title.toLowerCase().includes(needle) || r.contacts.some((c) => c.full_name.toLowerCase().includes(needle)))
    .filter((r) => matchesPresence(opts.email, r.contacts.some((c) => !!c.email?.trim())))
    .filter((r) => {
      if (opts.tel === "mobile" || opts.tel === "fixe") {
        const country = r.company.country ?? r.offer.country;
        return r.contacts.some((c) => [c.mobile, c.phone].some((n) => phoneKind(n, country) === opts.tel));
      }
      return matchesPresence(opts.tel, r.contacts.some((c) => !!(c.phone?.trim() || c.mobile?.trim())));
    });
}

/** Filtre « a un e-mail / n'a pas d'e-mail » (idem téléphone) ; undefined = pas de filtre. */
export type Presence = "avec" | "sans";
export const parsePresence = (v?: string): Presence | undefined => (v === "avec" || v === "sans" ? v : undefined);
/** Filtre téléphone : présence, ou type de numéro (mobile / fixe). */
export type PhoneFilter = Presence | "mobile" | "fixe";
export const parsePhoneFilter = (v?: string): PhoneFilter | undefined => (v === "mobile" || v === "fixe" ? v : parsePresence(v));
const matchesPresence = (want: Presence | undefined, has: boolean) => !want || (want === "avec" ? has : !has);

export async function getProspect(id: string) {
  if (isDemo) return null;
  const sb = await supabaseServer();
  const { data: company } = await sb.from("prospect_companies").select("*").eq("id", id).single();
  if (!company) return null;
  const [{ data: offers }, { data: contacts }, { data: activities }] = await Promise.all([
    sb.from("job_offers").select("*").eq("company_id", id).order("published_at", { ascending: false }),
    sb.from("prospect_contacts").select("*").eq("company_id", id).order("created_at"),
    sb.from("prospect_activities").select("*").eq("company_id", id).order("happened_at", { ascending: false }),
  ]);
  return {
    company: company as ProspectCompany & { workspace_id: string },
    offers: (offers ?? []) as JobOffer[],
    contacts: (contacts ?? []) as ProspectContact[],
    activities: (activities ?? []) as ProspectActivity[],
  };
}
