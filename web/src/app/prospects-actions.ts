"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { FLUGIA_ROLES } from "@/lib/prospects/roles";
import { ACTIVITY_KINDS, COUNTRIES, INDUSTRIES, LANGUAGES, SIZES, STATUSES, REQUIRED_FEEDBACK } from "@/lib/prospects/taxonomy";
import { findRecruiters, revealContact } from "@/lib/prospects/lusha";
import { bumpJoobleUsage, franceTravailToken, isJoobleCountry, joobleRequest, parseJoobleKeys, type JoobleUsage } from "@/lib/prospects/sources";
import { odooConnected, publishProspectToOdoo } from "@/lib/integrations/odoo";
import { fillApproaches } from "@/lib/prospects/approach";

type Result = { ok?: boolean; error?: string; message?: string } | null;

async function viewer() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  if (isDemo) throw new Error("Indisponible en mode démo.");
  return v;
}
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const pick = (form: FormData, key: string, allowed: readonly { key: string }[]) =>
  form.getAll(key).map(String).filter((x) => allowed.some((a) => a.key === x));

// ───────────── Listes suivies ─────────────

export async function saveWatchlist(form: FormData) {
  const v = await viewer();
  const id = String(form.get("id") ?? "");
  const row = {
    workspace_id: v.workspace.id,
    name: String(form.get("name") ?? "").trim() || "Ma liste",
    roles: pick(form, "roles", FLUGIA_ROLES),
    keywords: String(form.get("keywords") ?? "").split(/[\n,;]+/).map((s) => s.trim()).filter(Boolean).slice(0, 30),
    countries: pick(form, "countries", COUNTRIES),
    languages: pick(form, "languages", LANGUAGES),
    industries: pick(form, "industries", INDUSTRIES),
    sizes: pick(form, "sizes", SIZES),
    include_unknown: form.get("include_unknown") === "on",
    exclude_agencies: form.get("exclude_agencies") === "on",
    active: form.get("active") !== "off",
  };
  if (!row.roles.length && !row.keywords.length) redirect(`/reglages/listes?${id ? `edit=${id}&` : "nouvelle=1&"}erreur=roles`);
  if (!row.countries.length) row.countries = ["be", "fr"];
  const sb = await supabaseServer();
  if (id) await sb.from("prospect_watchlists").update(row).eq("id", id);
  else await sb.from("prospect_watchlists").insert({ ...row, created_by: v.user_id });
  revalidatePath("/prospects", "layout");
  revalidatePath("/reglages/listes");
  redirect("/reglages/listes?ok=1");
}

export async function setWatchlistActive(id: string, active: boolean) {
  await viewer();
  await (await supabaseServer()).from("prospect_watchlists").update({ active }).eq("id", id);
  revalidatePath("/prospects", "layout");
  revalidatePath("/reglages/listes");
}

export async function deleteWatchlist(id: string) {
  await viewer();
  await (await supabaseServer()).from("prospect_watchlists").delete().eq("id", id);
  revalidatePath("/prospects", "layout");
  revalidatePath("/reglages/listes");
}

// ───────────── Entreprises ─────────────

/** Changement de statut simple. « Démo » et « Perdu » passent par changeProspectStatus (signal / objection obligatoire). */
export async function setCompanyStatus(id: string, status: string) {
  await viewer();
  if (!STATUSES.some((s) => s.key === status) || REQUIRED_FEEDBACK[status]) return;
  await (await supabaseServer()).from("prospect_companies").update({ status }).eq("id", id);
  revalidatePath(`/prospects/${id}`);
  revalidatePath("/prospects");
}

export async function updateCompany(id: string, form: FormData) {
  await viewer();
  const website = String(form.get("website") ?? "").trim();
  const domain = website ? website.replace(/^https?:\/\//, "").replace(/^www\./, "").split("/")[0] : null;
  await (await supabaseServer())
    .from("prospect_companies")
    .update({ website: website || null, domain, size: String(form.get("size") ?? "") || null, industry: String(form.get("industry") ?? "") || null })
    .eq("id", id);
  revalidatePath(`/prospects/${id}`);
}

// ───────────── Approche commerciale ─────────────

export async function generateApproach(offerId: string): Promise<Result> {
  try {
    await viewer();
    if (!process.env.ANTHROPIC_API_KEY) return { error: "Clé IA non configurée (ANTHROPIC_API_KEY)." };
    // Vérifie l'accès à l'offre (RLS) avant le calcul, qui passe par le client administrateur
    const { data: own } = await (await supabaseServer()).from("job_offers").select("id").eq("id", offerId).maybeSingle();
    if (!own) return { error: "Offre introuvable." };
    const n = await fillApproaches([offerId]);
    revalidatePath("/prospects");
    return n ? { ok: true } : { error: "L'IA n'a pas pu rédiger l'approche, réessayez." };
  } catch (e) {
    return { error: msg(e) };
  }
}

// ───────────── Contacts ─────────────

export async function addContact(companyId: string, _prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await viewer();
    const full_name = String(form.get("full_name") ?? "").trim();
    if (!full_name) return { error: "Le nom est requis." };
    const val = (k: string) => String(form.get(k) ?? "").trim() || null;
    const { error } = await (await supabaseServer()).from("prospect_contacts").insert({
      workspace_id: v.workspace.id,
      company_id: companyId,
      full_name,
      job_title: val("job_title"),
      email: val("email"),
      phone: val("phone"),
      mobile: val("mobile"),
      linkedin_url: val("linkedin_url"),
      source: "manuel",
      revealed: true,
    });
    if (error) return { error: error.message };
    revalidatePath(`/prospects/${companyId}`);
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function deleteContact(id: string, companyId: string) {
  await viewer();
  await (await supabaseServer()).from("prospect_contacts").delete().eq("id", id);
  revalidatePath(`/prospects/${companyId}`);
}

export async function searchRecruiters(companyId: string): Promise<Result> {
  try {
    const v = await viewer();
    const n = await findRecruiters(companyId, v.workspace.id);
    revalidatePath(`/prospects/${companyId}`);
    return n ? { ok: true, message: `${n} contact${n > 1 ? "s" : ""} trouvé${n > 1 ? "s" : ""} (RH et direction).` } : { error: "Lusha n'a trouvé personne aux RH ou à la direction de cette entreprise. Ajoutez son site web pour affiner, ou ajoutez le contact à la main." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function revealRecruiter(contactId: string, companyId: string): Promise<Result> {
  try {
    const v = await viewer();
    await revealContact(contactId, v.workspace.id);
    revalidatePath(`/prospects/${companyId}`);
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

// ───────────── Historique des actions ─────────────

export async function addActivity(companyId: string, _prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await viewer();
    const kind = String(form.get("kind") ?? "note");
    if (!ACTIVITY_KINDS.some((k) => k.key === kind)) return { error: "Type d'action inconnu." };
    const body = String(form.get("body") ?? "").trim() || null;
    const when = String(form.get("happened_at") ?? "");
    const sb = await supabaseServer();
    const { error } = await sb.from("prospect_activities").insert({
      workspace_id: v.workspace.id,
      company_id: companyId,
      contact_id: String(form.get("contact_id") ?? "") || null,
      user_id: v.user_id,
      kind,
      body,
      happened_at: when ? new Date(when).toISOString() : new Date().toISOString(),
    });
    if (error) return { error: error.message };

    // Le statut avance tout seul : une première action fait passer « Nouveau » à « Contacté ».
    // (Plus de passage automatique en « Démo » : il exige un signal d'achat, choisi à la main.)
    const { data: co } = await sb.from("prospect_companies").select("status,odoo_synced_at").eq("id", companyId).single();
    const next = kind !== "note" && (co?.status === "new" || co?.status === "todo") ? "contacted" : null;
    if (next && co?.status !== next) await sb.from("prospect_companies").update({ status: next }).eq("id", companyId);

    // Déjà publiée dans Odoo : la note y part aussi
    let message: string | undefined;
    if (co?.odoo_synced_at)
      await publishProspectToOdoo(companyId, v.workspace.id, { createLead: false }).then(
        () => (message = "Ajouté à l'historique et envoyé dans Odoo."),
        () => (message = "Ajouté à l'historique. L'envoi vers Odoo a échoué : utilisez « Publier sur Odoo »."),
      );
    revalidatePath(`/prospects/${companyId}`);
    revalidatePath("/prospects");
    return { ok: true, message };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function deleteActivity(id: string, companyId: string) {
  await viewer();
  await (await supabaseServer()).from("prospect_activities").delete().eq("id", id);
  revalidatePath(`/prospects/${companyId}`);
}

// ───────────── Odoo ─────────────

export async function publishToOdoo(companyId: string): Promise<Result & { url?: string }> {
  try {
    const v = await viewer();
    if (!(await odooConnected(v.workspace.id))) return { error: "Connectez d'abord Odoo dans Réglages › Intégrations." };
    const r = await publishProspectToOdoo(companyId, v.workspace.id);
    revalidatePath(`/prospects/${companyId}`);
    return { ok: true, url: r.url, message: r.leadId ? "Société, contacts, opportunité et historique publiés dans Odoo." : "Société, contacts et historique publiés dans Odoo." };
  } catch (e) {
    return { error: msg(e) };
  }
}

// ───────────── Clés des sources (Réglages › Intégrations) ─────────────

export async function saveProspectSource(provider: "france_travail" | "adzuna" | "lusha", _prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await viewer();
    if (v.role === "member") return { error: "Réservé aux administrateurs." };
    const get = (k: string) => String(form.get(k) ?? "").trim();
    let row: { access_token: string; config: Record<string, string>; account_label: string };
    if (provider === "france_travail") {
      if (!get("client_id") || !get("client_secret")) return { error: "Identifiant et clé secrète requis." };
      await franceTravailToken({ clientId: get("client_id"), clientSecret: get("client_secret") });
      row = { access_token: get("client_secret"), config: { client_id: get("client_id") }, account_label: "francetravail.io" };
    } else if (provider === "adzuna") {
      if (!get("app_id") || !get("app_key")) return { error: "App ID et clé requis." };
      const res = await fetch(`https://api.adzuna.com/v1/api/jobs/be/search/1?app_id=${encodeURIComponent(get("app_id"))}&app_key=${encodeURIComponent(get("app_key"))}&results_per_page=1`);
      if (!res.ok) return { error: `Adzuna refuse ces identifiants (${res.status}).` };
      row = { access_token: get("app_key"), config: { app_id: get("app_id") }, account_label: "adzuna" };
    } else {
      if (!get("api_key")) return { error: "Clé API requise." };
      const res = await fetch("https://api.lusha.com/v3/contacts/prospecting/filters/departments", { headers: { api_key: get("api_key") } });
      if (res.status === 401) return { error: "Lusha refuse cette clé API." };
      row = { access_token: get("api_key"), config: {}, account_label: "lusha" };
    }
    await supabaseAdmin().from("integrations").upsert({ workspace_id: v.workspace.id, provider, connected_by: v.user_id, ...row });
    revalidatePath("/reglages/integrations");
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function removeProspectSource(provider: "france_travail" | "adzuna" | "lusha") {
  const v = await viewer();
  if (v.role === "member") throw new Error("Réservé aux administrateurs");
  await supabaseAdmin().from("integrations").delete().eq("workspace_id", v.workspace.id).eq("provider", provider);
  revalidatePath("/reglages/integrations");
}

// ───────────── Jooble : une clé par pays ─────────────

async function joobleRow(wsId: string) {
  const { data } = await supabaseAdmin().from("integrations").select("access_token,config").eq("workspace_id", wsId).eq("provider", "jooble").maybeSingle();
  return data as { access_token: string | null; config: { usage?: JoobleUsage } | null } | null;
}
const joobleLabel = (keys: object) => `Jooble · ${Object.keys(keys).map((c) => c.toUpperCase()).join(" · ")}`;

/** Teste la clé sur le domaine Jooble du pays (1 requête du quota), puis l'enregistre. */
export async function saveJoobleKey(country: string, _prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await viewer();
    if (v.role === "member") return { error: "Réservé aux administrateurs." };
    if (!isJoobleCountry(country)) return { error: "Pays non pris en charge." };
    const key = String(form.get("api_key") ?? "").trim();
    if (key.length < 10) return { error: "Clé API requise." };
    const { totalCount } = await joobleRequest(country, key, { keywords: "commercial", ResultOnPage: "1" });
    const row = await joobleRow(v.workspace.id);
    const keys = { ...parseJoobleKeys(row?.access_token ?? null), [country]: key };
    const usage = bumpJoobleUsage(row?.config?.usage ?? {}, country);
    await supabaseAdmin()
      .from("integrations")
      .upsert({ workspace_id: v.workspace.id, provider: "jooble", connected_by: v.user_id, access_token: JSON.stringify(keys), config: { ...(row?.config ?? {}), usage }, account_label: joobleLabel(keys) });
    revalidatePath("/reglages/integrations");
    return { ok: true, message: `Clé valide · ${totalCount.toLocaleString("fr-FR")} offres « commercial » en ce moment.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Supprime la clé d'un pays (et l'intégration s'il n'en reste aucune). */
export async function removeJoobleKey(country: string) {
  const v = await viewer();
  if (v.role === "member") throw new Error("Réservé aux administrateurs");
  const row = await joobleRow(v.workspace.id);
  const keys = parseJoobleKeys(row?.access_token ?? null);
  if (isJoobleCountry(country)) delete keys[country];
  const q = supabaseAdmin().from("integrations");
  if (!Object.keys(keys).length) await q.delete().eq("workspace_id", v.workspace.id).eq("provider", "jooble");
  else await q.update({ access_token: JSON.stringify(keys), account_label: joobleLabel(keys) }).eq("workspace_id", v.workspace.id).eq("provider", "jooble");
  revalidatePath("/reglages/integrations");
}
