import "server-only";
import { supabaseAdmin } from "../supabase/server";
import { getSourceKeys } from "./sources";

/**
 * Lusha API v3 (https://docs.lusha.com) :
 * 1. /v3/contacts/prospecting : personnes RH / direction d'une entreprise (aperçu, sans coordonnées) ;
 * 2. /v3/contacts/enrich : révèle email et téléphone (consomme des crédits, à la demande).
 */
const BASE = "https://api.lusha.com/v3";
const COUNTRY_EN: Record<string, string> = { be: "Belgium", fr: "France", ch: "Switzerland", lu: "Luxembourg", ma: "Morocco" };

async function lusha<T>(apiKey: string, path: string, init?: { method?: string; body?: unknown }): Promise<T> {
  const res = await fetch(`${BASE}${path}`, {
    method: init?.method ?? (init?.body ? "POST" : "GET"),
    headers: { api_key: apiKey, "Content-Type": "application/json", Accept: "application/json" },
    body: init?.body ? JSON.stringify(init.body) : undefined,
  });
  if (res.status === 401) throw new Error("Lusha : clé API refusée.");
  if (res.status === 402) throw new Error("Lusha : crédits épuisés.");
  if (res.status === 403) throw new Error("Lusha : accès API v3 non activé sur ce compte.");
  if (res.status === 429) throw new Error("Lusha : trop de requêtes, réessayez dans une minute.");
  if (!res.ok) throw new Error(`Lusha ${res.status} : ${(await res.text().catch(() => "")).slice(0, 160)}`);
  return (await res.json()) as T;
}

let deptCache: { key: string; values: string[] } | null = null;

/** Départements Lusha qui recrutent : RH, et la direction (dans les PME, c'est souvent le dirigeant qui recrute). */
async function recruitingDepartments(apiKey: string): Promise<string[]> {
  if (deptCache?.key === apiKey) return deptCache.values;
  try {
    const json = await lusha<{ values?: (string | { name?: string; value?: string })[] }>(apiKey, "/contacts/prospecting/filters/departments");
    const all = (json.values ?? []).map((v) => (typeof v === "string" ? v : v.name ?? v.value ?? "")).filter(Boolean);
    const values = all.filter((v) => /human|^hr|people|talent|recruit|c-suite|executive|general management|founder/i.test(v));
    deptCache = { key: apiKey, values: values.length ? values : ["Human Resources", "C-Suite"] };
  } catch {
    deptCache = { key: apiKey, values: ["Human Resources", "C-Suite"] };
  }
  return deptCache.values;
}

interface LushaPerson {
  id: string;
  firstName?: string;
  lastName?: string;
  fullName?: string;
  jobTitle?: { title?: string; departments?: string[]; seniority?: string } | string;
  company?: { name?: string; domain?: string };
  socialLinks?: { linkedin?: string };
  emails?: { email?: string; type?: string }[];
  phones?: { number?: string; phoneType?: string; type?: string }[];
  error?: { code?: string; message?: string };
}

const title = (p: LushaPerson) => (typeof p.jobTitle === "string" ? p.jobTitle : p.jobTitle?.title) ?? null;
const fullName = (p: LushaPerson) => p.fullName ?? [p.firstName, p.lastName].filter(Boolean).join(" ").trim();

async function keyFor(workspaceId: string) {
  const k = (await getSourceKeys(workspaceId)).lusha;
  if (!k) throw new Error("Lusha n'est pas connecté : ajoutez votre clé API dans Réglages › Intégrations.");
  return k.apiKey;
}

/** Cherche les recruteurs / dirigeants d'une entreprise et les enregistre (sans coordonnées). */
export async function findRecruiters(companyId: string, workspaceId: string) {
  const db = supabaseAdmin();
  const { data: co } = await db.from("prospect_companies").select("*").eq("id", companyId).eq("workspace_id", workspaceId).single();
  if (!co) throw new Error("Entreprise introuvable");
  const apiKey = await keyFor(workspaceId);
  const companies: Record<string, unknown> = { names: [co.name] };
  if (co.domain) companies.domains = [co.domain];
  if (co.country && COUNTRY_EN[co.country]) companies.locations = [{ country: COUNTRY_EN[co.country] }];
  const departments = await recruitingDepartments(apiKey);

  const search = (withLocation: boolean) =>
    lusha<{ results?: LushaPerson[] }>(apiKey, "/contacts/prospecting", {
      body: {
        pagination: { page: 0, size: 10 },
        filters: {
          contacts: { include: { departments } },
          companies: { include: withLocation ? companies : { names: companies.names, ...(co.domain ? { domains: [co.domain] } : {}) } },
        },
        options: { includePartialProfiles: true, maxContactsPerCompany: 10 },
      },
    });
  let results = (await search(true)).results ?? [];
  if (!results.length && companies.locations) results = (await search(false)).results ?? [];
  results = results.filter((p) => p.id && !p.error);

  if (results.length) {
    await db.from("prospect_contacts").upsert(
      results.map((p) => ({
        workspace_id: workspaceId,
        company_id: companyId,
        full_name: fullName(p) || "Contact",
        job_title: title(p),
        linkedin_url: p.socialLinks?.linkedin ?? null,
        source: "lusha",
        external_id: String(p.id),
      })),
      { onConflict: "company_id,source,external_id", ignoreDuplicates: true },
    );
    const domain = results.find((p) => p.company?.domain)?.company?.domain;
    if (domain && !co.domain) await db.from("prospect_companies").update({ domain, website: co.website ?? `https://${domain}` }).eq("id", companyId);
  }
  return results.length;
}

/** Révèle email et téléphone d'un contact Lusha (consomme des crédits Lusha). */
export async function revealContact(contactId: string, workspaceId: string) {
  const db = supabaseAdmin();
  const { data: c } = await db.from("prospect_contacts").select("*").eq("id", contactId).eq("workspace_id", workspaceId).single();
  if (!c) throw new Error("Contact introuvable");
  if (c.source !== "lusha" || !c.external_id) throw new Error("Seuls les contacts trouvés via Lusha peuvent être révélés.");
  const apiKey = await keyFor(workspaceId);
  let json = await lusha<{ results?: LushaPerson[]; job?: { id: string; retryAfter?: number } }>(apiKey, "/contacts/enrich", {
    body: { ids: [c.external_id], reveal: ["emails", "phones"] },
  });
  // Enrichissement asynchrone : on attend le résultat quelques secondes
  for (let i = 0; i < 5 && json.job && !json.results?.length; i++) {
    await new Promise((r) => setTimeout(r, Math.min(10, json.job?.retryAfter ?? 3) * 1000));
    json = await lusha(apiKey, `/contacts/jobs/${json.job!.id}`);
  }
  const p = json.results?.[0];
  if (!p || p.error) throw new Error(p?.error?.code === "COMPLIANCE_RESTRICTED" ? "Lusha ne peut pas révéler ce contact (restriction RGPD)." : "Aucune coordonnée trouvée par Lusha.");
  const emails = (p.emails ?? []).map((e) => e.email).filter(Boolean) as string[];
  const phones = p.phones ?? [];
  const mobile = phones.find((x) => /mobile/i.test(x.phoneType ?? x.type ?? ""))?.number ?? null;
  const direct = phones.find((x) => x.number && x.number !== mobile)?.number ?? null;
  await db
    .from("prospect_contacts")
    .update({
      email: emails[0] ?? c.email,
      phone: direct ?? c.phone,
      mobile: mobile ?? c.mobile,
      job_title: title(p) ?? c.job_title,
      linkedin_url: p.socialLinks?.linkedin ?? c.linkedin_url,
      revealed: true,
    })
    .eq("id", contactId);
  return { email: emails[0] ?? null, phone: direct, mobile };
}
