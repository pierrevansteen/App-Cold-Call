/**
 * Client de l'API Cloud WhatsApp de Meta (Graph API). Adapté de wacrm (licence MIT) :
 * paramètres nommés (jamais d'ordre à retenir), erreurs Meta conservées et traduites en français.
 */

// Version de la Graph API (celle proposée par Meta pour les nouvelles apps ; à relever quand Meta l'annonce obsolète)
const GRAPH = `https://graph.facebook.com/${process.env.META_GRAPH_VERSION || "v25.0"}`;

export class MetaApiError extends Error {
  constructor(
    message: string,
    readonly code: number | null,
    readonly subcode: number | null,
    readonly httpStatus: number,
    readonly details: string | null,
  ) {
    super(message);
    this.name = "MetaApiError";
  }
}

type Creds = { accessToken: string };

async function graph<T>(path: string, init: RequestInit & Creds): Promise<T> {
  const { accessToken, ...rest } = init;
  const res = await fetch(`${GRAPH}/${path}`, {
    ...rest,
    headers: { Authorization: `Bearer ${accessToken}`, ...(rest.body ? { "Content-Type": "application/json" } : {}), ...(rest.headers ?? {}) },
    cache: "no-store",
  });
  if (!res.ok) {
    let msg = `Erreur Meta ${res.status}`;
    let code: number | null = null;
    let sub: number | null = null;
    let details: string | null = null;
    try {
      const j = (await res.json()) as { error?: { message?: string; code?: number; error_subcode?: number; error_data?: { details?: string } } };
      msg = j.error?.message ?? msg;
      code = j.error?.code ?? null;
      sub = j.error?.error_subcode ?? null;
      details = j.error?.error_data?.details ?? null;
    } catch {
      /* corps non JSON */
    }
    console.error("[meta]", init.method ?? "GET", path.split("?")[0], res.status, code, sub, msg, details ?? "");
    throw new MetaApiError(msg, code, sub, res.status, details);
  }
  return (await res.json()) as T;
}

/** Erreur Meta → phrase claire pour l'utilisateur (codes les plus fréquents de l'API WhatsApp). */
export function explainMetaError(e: unknown): string {
  if (!(e instanceof MetaApiError)) return e instanceof Error ? e.message : String(e);
  const known: Record<number, string> = {
    190: "Le jeton d'accès Meta a expiré ou a été révoqué : générez un jeton permanent (utilisateur système) et mettez-le à jour dans Réglages › WhatsApp.",
    10: "Le jeton n'a pas les permissions WhatsApp (whatsapp_business_messaging et whatsapp_business_management).",
    100: "Paramètre refusé par Meta. Vérifiez le Phone Number ID, le WABA ID et le modèle utilisé.",
    368: "Meta a temporairement bloqué ce numéro pour non-respect de ses règles. Réduisez les envois et vérifiez la qualité du numéro.",
    131026: "Message non délivrable : ce numéro n'a pas WhatsApp, ou il n'a pas accepté les nouvelles conditions de WhatsApp.",
    131030: "Numéro de test : ce destinataire n'est pas dans la liste des numéros autorisés de votre app Meta.",
    131047: "La fenêtre de 24 h est fermée : le contact n'a pas écrit depuis plus de 24 h. Envoyez un modèle validé.",
    131048: "Limite anti-spam atteinte : trop de messages non lus ou bloqués. Ralentissez les envois.",
    131049: "Meta a choisi de ne pas délivrer ce message marketing pour préserver l'expérience du contact. Réessayez plus tard.",
    131051: "Type de message non pris en charge.",
    131056: "Trop de messages envoyés au même contact en peu de temps. Patientez avant de réessayer.",
    132000: "Le nombre de variables ne correspond pas au modèle.",
    132001: "Ce modèle n'existe pas (ou pas dans cette langue) pour ce compte WhatsApp Business.",
    132007: "Le contenu du modèle ne respecte pas les règles de Meta.",
    132015: "Ce modèle est en pause (qualité faible). Utilisez-en un autre.",
    132016: "Ce modèle a été désactivé par Meta.",
    133010: "Le numéro n'est pas encore enregistré sur l'API Cloud. Terminez son enregistrement dans le gestionnaire WhatsApp de Meta.",
    80007: "Limite de requêtes Meta atteinte. Réessayez dans quelques minutes.",
    130429: "Limite de débit Meta atteinte. Réessayez dans quelques minutes.",
  };
  // Message d'origine de Meta toujours joint (indispensable pour diagnostiquer un refus)
  const raw = [e.message, e.details].filter(Boolean).join(" — ");
  const hint = e.code != null ? known[e.code] : undefined;
  return hint ? `${hint} [Meta ${e.code}${e.subcode ? `/${e.subcode}` : ""} : ${raw}]` : `Erreur Meta${e.code != null ? ` ${e.code}` : ""} : ${raw}`;
}

// ───────────── Numéro ─────────────

export type PhoneInfo = { id: string; display_phone_number?: string; verified_name?: string; quality_rating?: string };

export function getPhoneNumber(a: Creds & { phoneNumberId: string }) {
  return graph<PhoneInfo>(`${encodeURIComponent(a.phoneNumberId)}?fields=id,display_phone_number,verified_name,quality_rating`, { accessToken: a.accessToken });
}

/** App Meta à laquelle appartient le jeton (pour vérifier que c'est bien elle qui est abonnée au compte). */
export function getTokenApp(a: Creds) {
  return graph<{ id: string; name?: string }>("app?fields=id,name", { accessToken: a.accessToken });
}

/** Apps abonnées aux événements du compte WhatsApp Business. */
export async function getSubscribedApps(a: Creds & { wabaId: string }): Promise<{ id: string; name: string | null }[]> {
  const r = await graph<{ data?: { whatsapp_business_api_data?: { id?: string; name?: string } }[] }>(`${encodeURIComponent(a.wabaId)}/subscribed_apps`, { accessToken: a.accessToken });
  return (r.data ?? []).map((d) => ({ id: String(d.whatsapp_business_api_data?.id ?? ""), name: d.whatsapp_business_api_data?.name ?? null })).filter((d) => d.id);
}

/** Abonne l'app Meta aux événements du compte WhatsApp Business (sinon le webhook ne reçoit rien). */
export function subscribeWaba(a: Creds & { wabaId: string }) {
  return graph<{ success: boolean }>(`${encodeURIComponent(a.wabaId)}/subscribed_apps`, { method: "POST", accessToken: a.accessToken });
}

// ───────────── Envoi ─────────────

type SendResult = { messages: { id: string }[] };

async function send(a: Creds & { phoneNumberId: string }, payload: Record<string, unknown>): Promise<string> {
  const r = await graph<SendResult>(`${encodeURIComponent(a.phoneNumberId)}/messages`, {
    method: "POST",
    accessToken: a.accessToken,
    body: JSON.stringify({ messaging_product: "whatsapp", recipient_type: "individual", ...payload }),
  });
  const id = r.messages?.[0]?.id;
  if (!id) throw new Error("Meta a accepté le message sans renvoyer d'identifiant.");
  return id;
}

/** Message libre : uniquement dans la fenêtre de 24 h après le dernier message du contact. */
export function sendText(a: Creds & { phoneNumberId: string; to: string; text: string; replyTo?: string }) {
  return send(a, { to: a.to, type: "text", text: { body: a.text, preview_url: true }, ...(a.replyTo ? { context: { message_id: a.replyTo } } : {}) });
}

/** Modèle validé : obligatoire pour un premier message ou hors fenêtre de 24 h. */
export function sendTemplate(a: Creds & { phoneNumberId: string; to: string; name: string; language: string; bodyParams?: string[]; headerParams?: string[] }) {
  const components: Record<string, unknown>[] = [];
  if (a.headerParams?.length) components.push({ type: "header", parameters: a.headerParams.map((t) => ({ type: "text", text: t })) });
  if (a.bodyParams?.length) components.push({ type: "body", parameters: a.bodyParams.map((t) => ({ type: "text", text: t })) });
  return send(a, { to: a.to, type: "template", template: { name: a.name, language: { code: a.language }, ...(components.length ? { components } : {}) } });
}

/** Marque le message reçu comme lu et affiche « en train d'écrire… » pendant que l'agent rédige. */
export async function markRead(a: Creds & { phoneNumberId: string; messageId: string; typing?: boolean }) {
  await graph(`${encodeURIComponent(a.phoneNumberId)}/messages`, {
    method: "POST",
    accessToken: a.accessToken,
    body: JSON.stringify({ messaging_product: "whatsapp", status: "read", message_id: a.messageId, ...(a.typing ? { typing_indicator: { type: "text" } } : {}) }),
  }).catch(() => undefined); // facultatif : ne bloque jamais une réponse
}

// ───────────── Médias ─────────────

export function getMediaUrl(a: Creds & { mediaId: string }) {
  return graph<{ url: string; mime_type?: string; file_size?: number }>(encodeURIComponent(a.mediaId), { accessToken: a.accessToken });
}

export async function downloadMedia(a: Creds & { url: string }): Promise<Response> {
  const res = await fetch(a.url, { headers: { Authorization: `Bearer ${a.accessToken}` }, cache: "no-store" });
  if (!res.ok) throw new Error(`Média indisponible (${res.status})`);
  return res;
}

// ───────────── Modèles de messages ─────────────

export type MetaTemplateComponent = {
  type: "HEADER" | "BODY" | "FOOTER" | "BUTTONS";
  format?: string;
  text?: string;
  buttons?: { type: string; text: string; url?: string; phone_number?: string }[];
};
export type MetaTemplate = { id: string; name: string; language: string; status: string; category?: string; components?: MetaTemplateComponent[]; rejected_reason?: string };

export async function listTemplates(a: Creds & { wabaId: string }): Promise<MetaTemplate[]> {
  const out: MetaTemplate[] = [];
  let path: string | null = `${encodeURIComponent(a.wabaId)}/message_templates?fields=id,name,language,status,category,components,rejected_reason&limit=100`;
  for (let page = 0; path && page < 20; page++) {
    const r: { data: MetaTemplate[]; paging?: { next?: string } } = await graph(path, { accessToken: a.accessToken });
    out.push(...(r.data ?? []));
    path = r.paging?.next ? r.paging.next.replace(`${GRAPH}/`, "") : null;
  }
  return out;
}

export function createTemplate(
  a: Creds & {
    wabaId: string;
    name: string;
    language: string;
    category: "MARKETING" | "UTILITY";
    body: string;
    bodyExamples: string[];
    header?: string | null;
    footer?: string | null;
    quickReplies?: string[];
  },
) {
  const components: Record<string, unknown>[] = [];
  if (a.header) components.push({ type: "HEADER", format: "TEXT", text: a.header });
  components.push({ type: "BODY", text: a.body, ...(a.bodyExamples.length ? { example: { body_text: [a.bodyExamples] } } : {}) });
  if (a.footer) components.push({ type: "FOOTER", text: a.footer });
  if (a.quickReplies?.length) components.push({ type: "BUTTONS", buttons: a.quickReplies.map((t) => ({ type: "QUICK_REPLY", text: t })) });
  return graph<{ id: string; status?: string; category?: string }>(`${encodeURIComponent(a.wabaId)}/message_templates`, {
    method: "POST",
    accessToken: a.accessToken,
    body: JSON.stringify({ name: a.name, language: a.language, category: a.category, components }),
  });
}

export function deleteTemplate(a: Creds & { wabaId: string; name: string; metaId?: string | null }) {
  const q = new URLSearchParams({ name: a.name, ...(a.metaId ? { hsm_id: a.metaId } : {}) });
  return graph<{ success: boolean }>(`${encodeURIComponent(a.wabaId)}/message_templates?${q}`, { method: "DELETE", accessToken: a.accessToken });
}
