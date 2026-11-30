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
