/**
 * Lecture des notifications du webhook WhatsApp (sans base de données : testée dans tests/whatsapp-parse.test.ts).
 * Format Meta : entry[].changes[].value.{ metadata.phone_number_id, contacts[], messages[], statuses[] }.
 */

export type InboundKind =
  | "text" | "image" | "video" | "audio" | "document" | "sticker" | "location" | "contacts"
  | "interactive" | "button" | "reaction" | "unsupported";

export interface InboundMessage {
  phoneNumberId: string;
  from: string; // chiffres
  profileName: string | null;
  wamid: string;
  at: string; // ISO
  kind: InboundKind;
  body: string | null;
  mediaId: string | null;
  mediaMime: string | null;
  mediaName: string | null;
  /** Message auquel le contact répond (citation) ou qu'il a réagi. */
  contextId: string | null;
}

export interface StatusUpdate {
  phoneNumberId: string;
  wamid: string;
  status: "sent" | "delivered" | "read" | "failed";
  at: string;
  recipient: string | null;
  error: string | null;
}

type Json = Record<string, unknown>;
const obj = (v: unknown): Json => (v && typeof v === "object" ? (v as Json) : {});
const str = (v: unknown): string | null => (typeof v === "string" && v ? v : null);
const arr = (v: unknown): unknown[] => (Array.isArray(v) ? v : []);
const iso = (ts: unknown) => {
  const n = Number(ts);
  return Number.isFinite(n) && n > 0 ? new Date(n * 1000).toISOString() : new Date().toISOString();
};

export function parseWebhook(body: unknown): { messages: InboundMessage[]; statuses: StatusUpdate[] } {
  const messages: InboundMessage[] = [];
  const statuses: StatusUpdate[] = [];
  for (const entry of arr(obj(body).entry)) {
    for (const change of arr(obj(entry).changes)) {
      const value = obj(obj(change).value);
      const phoneNumberId = str(obj(value.metadata).phone_number_id);
      if (!phoneNumberId) continue;
      const names = new Map<string, string>();
      for (const c of arr(value.contacts)) {
        const id = str(obj(c).wa_id);
        const name = str(obj(obj(c).profile).name);
        if (id && name) names.set(id, name);
      }
      for (const m of arr(value.messages)) {
        const msg = obj(m);
        const from = String(msg.from ?? "").replace(/\D/g, "");
        const wamid = str(msg.id);
        if (!from || !wamid) continue;
        messages.push({ phoneNumberId, from, profileName: names.get(from) ?? null, wamid, at: iso(msg.timestamp), ...content(msg) });
      }
      for (const s of arr(value.statuses)) {
        const st = obj(s);
        const status = str(st.status);
        const wamid = str(st.id);
        if (!wamid || !status || !["sent", "delivered", "read", "failed"].includes(status)) continue;
        const err = obj(arr(st.errors)[0]);
        const errText = str(obj(err.error_data).details) ?? str(err.message) ?? str(err.title);
        statuses.push({
          phoneNumberId,
          wamid,
          status: status as StatusUpdate["status"],
          at: iso(st.timestamp),
          recipient: str(st.recipient_id),
          error: status === "failed" ? [err.code, errText].filter(Boolean).join(" · ") || "Échec de l'envoi" : null,
        });
      }
    }
  }
  return { messages, statuses };
}

function content(m: Json): Pick<InboundMessage, "kind" | "body" | "mediaId" | "mediaMime" | "mediaName" | "contextId"> {
  const type = str(m.type) ?? "unsupported";
  const none = { mediaId: null, mediaMime: null, mediaName: null, contextId: str(obj(m.context).id) };
  const media = (k: string) => {
    const x = obj(m[k]);
    return { mediaId: str(x.id), mediaMime: str(x.mime_type), mediaName: str(x.filename), contextId: none.contextId };
  };
  switch (type) {
    case "text":
      return { kind: "text", body: str(obj(m.text).body), ...none };
    case "image":
    case "video":
    case "sticker":
      return { kind: type, body: str(obj(m[type]).caption), ...media(type) };
    case "document":
      return { kind: "document", body: str(obj(m.document).caption) ?? str(obj(m.document).filename), ...media("document") };
    case "audio":
    case "voice":
      return { kind: "audio", body: null, ...media(type) };
    case "location": {
      const l = obj(m.location);
      const label = [str(l.name), str(l.address)].filter(Boolean).join(", ");
      return { kind: "location", body: `${label ? `${label} · ` : ""}${l.latitude},${l.longitude}`, ...none };
    }
    case "contacts": {
      const c = obj(arr(m.contacts)[0]);
      const name = str(obj(c.name).formatted_name);
      const phone = str(obj(arr(c.phones)[0]).phone);
      return { kind: "contacts", body: [name, phone].filter(Boolean).join(" · ") || null, ...none };
    }
    case "interactive": {
      const i = obj(m.interactive);
      const reply = obj(i.button_reply ?? i.list_reply);
      return { kind: "interactive", body: str(reply.title) ?? str(reply.id), ...none };
    }
    case "button":
      return { kind: "button", body: str(obj(m.button).text) ?? str(obj(m.button).payload), ...none };
    case "reaction": {
      const r = obj(m.reaction);
      return { kind: "reaction", body: str(r.emoji), mediaId: null, mediaMime: null, mediaName: null, contextId: str(r.message_id) };
    }
    default:
      return { kind: "unsupported", body: null, ...none };
  }
}

/** Ordre des statuts : un « delivered » arrivé après « read » ne doit pas faire reculer le message. */
export const STATUS_RANK: Record<string, number> = { pending: 0, sent: 1, delivered: 2, read: 3, failed: 4, received: 0 };
export const isStatusForward = (from: string, to: string) => to === "failed" || (STATUS_RANK[to] ?? 0) > (STATUS_RANK[from] ?? 0);
