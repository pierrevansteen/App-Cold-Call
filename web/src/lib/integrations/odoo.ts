import "server-only";
import { supabaseAdmin } from "../supabase/server";
import type { AnalysisResult } from "../analysis/schema";

/**
 * Odoo (Online, Odoo.sh ou auto-hébergé, v14+) via l'API JSON-RPC externe.
 * Connexion : URL de l'instance, nom de la base, identifiant (email) et clé API
 * (Odoo › Préférences › Sécurité du compte › Nouvelle clé API).
 */
export interface OdooConfig {
  url: string;
  db: string;
  login: string;
}

async function rpc<T>(url: string, service: string, method: string, args: unknown[]): Promise<T> {
  const res = await fetch(`${url.replace(/\/+$/, "")}/jsonrpc`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ jsonrpc: "2.0", method: "call", params: { service, method, args }, id: Date.now() }),
  });
  if (!res.ok) throw new Error(`Odoo ${res.status}`);
  const json = await res.json();
  if (json.error) throw new Error(json.error.data?.message ?? json.error.message ?? "Erreur Odoo");
  return json.result as T;
}

export function normalizeUrl(raw: string) {
  const u = new URL(raw.trim().startsWith("http") ? raw.trim() : `https://${raw.trim()}`);
  return `${u.protocol}//${u.host}`;
}

/** Vérifie les identifiants et renvoie l'identifiant utilisateur Odoo. */
export async function odooAuthenticate(cfg: OdooConfig, apiKey: string): Promise<number> {
  const uid = await rpc<number | false>(cfg.url, "common", "authenticate", [cfg.db, cfg.login, apiKey, {}]);
  if (!uid) throw new Error("Identifiants Odoo refusés : vérifiez la base, l'email et la clé API.");
  return uid;
}

async function execute<T>(cfg: OdooConfig, uid: number, key: string, model: string, method: string, args: unknown[], kwargs: Record<string, unknown> = {}) {
  return rpc<T>(cfg.url, "object", "execute_kw", [cfg.db, uid, key, model, method, args, kwargs]);
}

/** Enregistre (ou remplace) la connexion Odoo d'un espace après l'avoir testée. */
export async function connectOdoo(workspaceId: string, userId: string, input: OdooConfig & { apiKey: string }) {
  const cfg: OdooConfig = { url: normalizeUrl(input.url), db: input.db.trim(), login: input.login.trim() };
  const uid = await odooAuthenticate(cfg, input.apiKey.trim());
  await supabaseAdmin()
    .from("integrations")
    .upsert({
      workspace_id: workspaceId,
      provider: "odoo",
      access_token: input.apiKey.trim(),
      account_label: cfg.url.replace(/^https?:\/\//, ""),
      config: { ...cfg, uid },
      connected_by: userId,
    });
}

export async function disconnectOdoo(workspaceId: string) {
  await supabaseAdmin().from("integrations").delete().eq("workspace_id", workspaceId).eq("provider", "odoo");
}

/**
 * Ajoute une note de résumé dans le fil de discussion (chatter) :
 * sur l'opportunité CRM ouverte du contact si elle existe, sinon sur le contact.
 * Le contact est cherché par nom, puis par entreprise.
 */
export async function syncCallToOdoo(callId: string) {
  const db = supabaseAdmin();
  const { data: call } = await db.from("calls").select("*").eq("id", callId).single();
  if (!call?.analysis) return;
  const { data: integ } = await db.from("integrations").select("*").eq("workspace_id", call.workspace_id).eq("provider", "odoo").single();
  if (!integ?.access_token) return;
  const cfg = integ.config as OdooConfig & { uid?: number };
  const key = integ.access_token as string;
  const uid = cfg.uid ?? (await odooAuthenticate(cfg, key));

  let partnerId: number | null = null;
  for (const name of [call.prospect_name, call.prospect_company].filter(Boolean)) {
    const ids = await execute<number[]>(cfg, uid, key, "res.partner", "search", [[["name", "ilike", name]]], { limit: 1 });
    if (ids.length) {
      partnerId = ids[0];
      break;
    }
  }
  if (!partnerId) return; // aucun contact correspondant : on n'invente rien dans le CRM

  let model = "res.partner";
  let recordId = partnerId;
  try {
    const leads = await execute<number[]>(cfg, uid, key, "crm.lead", "search", [[["partner_id", "=", partnerId], ["active", "=", true]]], {
      limit: 1,
      order: "write_date desc",
    });
    if (leads.length) {
      model = "crm.lead";
      recordId = leads[0];
    }
  } catch {
    /* module CRM non installé : note sur le contact */
  }

  const body = noteText(call.analysis, `${process.env.NEXT_PUBLIC_APP_URL}/appels/${callId}`);
  await execute(cfg, uid, key, model, "message_post", [[recordId]], { body, message_type: "comment", subtype_xmlid: "mail.mt_note" });
  await db.from("calls").update({ odoo_synced_at: new Date().toISOString() }).eq("id", callId);
}

/** Texte brut : les versions récentes d'Odoo échappent le HTML reçu par l'API. */
export function noteText(a: AnalysisResult, url: string) {
  const li = (xs: string[]) => xs.map((x) => `• ${x}`).join("\n");
  return [
    `Appel analysé par FLUGIA : ${a.title}`,
    a.verdict_reason,
    "",
    "L'essentiel :",
    li(a.key_points),
    "",
    "Prochaines étapes :",
    li([...a.next_steps.rep, ...a.next_steps.prospect]),
    "",
    `Analyse complète : ${url}`,
  ].join("\n");
}

// ───────────── Prospection : publication d'une entreprise, de ses contacts et de l'historique ─────────────

const KIND_LABEL: Record<string, string> = {
  call: "Appel téléphonique",
  email: "Email envoyé",
  whatsapp: "Message WhatsApp",
  linkedin: "Message LinkedIn",
  meeting: "Rendez-vous",
  note: "Note",
};

async function odooFor(workspaceId: string) {
  const { data: integ } = await supabaseAdmin().from("integrations").select("*").eq("workspace_id", workspaceId).eq("provider", "odoo").single();
  if (!integ?.access_token) return null;
  const cfg = integ.config as OdooConfig & { uid?: number };
  const key = integ.access_token as string;
  const uid = cfg.uid ?? (await odooAuthenticate(cfg, key));
  return { cfg, key, uid };
}

export async function odooConnected(workspaceId: string) {
  const { data } = await supabaseAdmin().from("integrations").select("provider").eq("workspace_id", workspaceId).eq("provider", "odoo").maybeSingle();
  return !!data;
}

/**
 * Crée ou met à jour dans Odoo : la société (res.partner), ses contacts (enfants), une opportunité CRM
 * si le module CRM est installé, puis ajoute en notes les actions pas encore envoyées.
 */
export async function publishProspectToOdoo(companyId: string, workspaceId: string, opts: { createLead?: boolean } = {}) {
  const odoo = await odooFor(workspaceId);
  if (!odoo) throw new Error("Odoo n'est pas connecté : Réglages › Intégrations.");
  const { cfg, key, uid } = odoo;
  const ex = <T,>(model: string, method: string, args: unknown[], kwargs: Record<string, unknown> = {}) => execute<T>(cfg, uid, key, model, method, args, kwargs);
  const db = supabaseAdmin();
  const { data: co } = await db.from("prospect_companies").select("*").eq("id", companyId).eq("workspace_id", workspaceId).single();
  if (!co) throw new Error("Entreprise introuvable");
  const [{ data: contacts }, { data: offers }, { data: acts }] = await Promise.all([
    db.from("prospect_contacts").select("*").eq("company_id", companyId),
    db.from("job_offers").select("title,url,published_at,location").eq("company_id", companyId).order("published_at", { ascending: false }).limit(10),
    db.from("prospect_activities").select("*").eq("company_id", companyId).is("odoo_synced_at", null).order("happened_at"),
  ]);

  let countryId: number | false = false;
  if (co.country) {
    const ids = await ex<number[]>("res.country", "search", [[["code", "=", String(co.country).toUpperCase()]]], { limit: 1 }).catch(() => []);
    countryId = ids[0] ?? false;
  }

  // Société : celle déjà liée, sinon recherche par nom, sinon création
  let partnerId: number | null = co.odoo_partner_id;
  if (partnerId) {
    const still = await ex<number[]>("res.partner", "search", [[["id", "=", partnerId]]], { limit: 1 });
    if (!still.length) partnerId = null;
  }
  if (!partnerId) {
    const ids = await ex<number[]>("res.partner", "search", [[["is_company", "=", true], ["name", "=ilike", co.name]]], { limit: 1 });
    partnerId = ids[0] ?? null;
  }
  const companyVals: Record<string, unknown> = { name: co.name, is_company: true };
  if (co.website) companyVals.website = co.website;
  if (co.city) companyVals.city = String(co.city).replace(/^\d+\s*-\s*/, "");
  if (countryId) companyVals.country_id = countryId;
  if (partnerId) await ex("res.partner", "write", [[partnerId], companyVals]);
  else partnerId = await ex<number>("res.partner", "create", [companyVals]);

  // Contacts
  for (const c of contacts ?? []) {
    const vals: Record<string, unknown> = { name: c.full_name, parent_id: partnerId, type: "contact" };
    if (c.job_title) vals.function = c.job_title;
    if (c.email) vals.email = c.email;
    if (c.phone) vals.phone = c.phone;
    if (c.mobile) vals.mobile = c.mobile;
    let id: number | null = c.odoo_partner_id;
    if (!id) {
      const found = await ex<number[]>("res.partner", "search", [[["parent_id", "=", partnerId], ["name", "=ilike", c.full_name]]], { limit: 1 });
      id = found[0] ?? null;
    }
    if (id) await ex("res.partner", "write", [[id], vals]).catch(() => ex("res.partner", "write", [[id], { ...vals, mobile: undefined }]));
    else id = await ex<number>("res.partner", "create", [vals]).catch(() => { delete vals.mobile; return ex<number>("res.partner", "create", [vals]); });
    await db.from("prospect_contacts").update({ odoo_partner_id: id }).eq("id", c.id);
  }

  // Opportunité CRM (si le module est installé)
  let leadId: number | null = co.odoo_lead_id;
  if (!leadId && opts.createLead !== false) {
    try {
      const open = await ex<number[]>("crm.lead", "search", [[["partner_id", "=", partnerId], ["active", "=", true]]], { limit: 1, order: "write_date desc" });
      leadId = open[0] ?? (await ex<number>("crm.lead", "create", [{
        name: `Prospection FLUGIA – ${co.name}`,
        partner_id: partnerId,
        type: "opportunity",
        description: (offers ?? []).map((o) => `Recrute : ${o.title}${o.location ? ` (${o.location})` : ""}${o.url ? ` – ${o.url}` : ""}`).join("\n"),
      }]));
    } catch {
      leadId = null; // module CRM absent : tout reste sur la fiche société
    }
  }

  // Notes : offres (à la première publication) puis historique des actions
  const target = leadId ? { model: "crm.lead", id: leadId } : { model: "res.partner", id: partnerId };
  const post = (body: string) => ex(target.model, "message_post", [[target.id]], { body, message_type: "comment", subtype_xmlid: "mail.mt_note" });
  if (!co.odoo_synced_at && offers?.length)
    await post(["Offres d'emploi repérées par FLUGIA :", ...offers.map((o) => `• ${o.title}${o.location ? ` (${o.location})` : ""}${o.url ? ` – ${o.url}` : ""}`)].join("\n"));
  const names = Object.fromEntries((contacts ?? []).map((c) => [c.id, c.full_name]));
  for (const a of acts ?? []) {
    const when = new Intl.DateTimeFormat("fr-BE", { dateStyle: "short", timeStyle: "short", timeZone: "Europe/Brussels" }).format(new Date(a.happened_at));
    await post(`${KIND_LABEL[a.kind] ?? a.kind}${a.contact_id && names[a.contact_id] ? ` avec ${names[a.contact_id]}` : ""} – ${when}${a.body ? `\n${a.body}` : ""}`);
    await db.from("prospect_activities").update({ odoo_synced_at: new Date().toISOString() }).eq("id", a.id);
  }

  await db.from("prospect_companies").update({ odoo_partner_id: partnerId, odoo_lead_id: leadId, odoo_synced_at: new Date().toISOString() }).eq("id", companyId);
  return { partnerId, leadId, url: odooRecordUrl(cfg.url, leadId ? "crm.lead" : "res.partner", (leadId ?? partnerId)!) };
}

export const odooRecordUrl = (base: string, model: string, id: number) => `${base.replace(/\/+$/, "")}/web#id=${id}&model=${model}&view_type=form`;

/** URL Odoo de l'entreprise (pour un lien direct depuis la fiche prospect). */
export async function odooBaseUrl(workspaceId: string): Promise<string | null> {
  const { data } = await supabaseAdmin().from("integrations").select("config").eq("workspace_id", workspaceId).eq("provider", "odoo").maybeSingle();
  return (data?.config as { url?: string } | undefined)?.url ?? null;
}
