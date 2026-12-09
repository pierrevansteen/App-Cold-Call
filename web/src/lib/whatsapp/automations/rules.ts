import { REQUIRED_FEEDBACK, STATUSES } from "@/lib/prospects/taxonomy";
import { fold, type VarSpec, VAR_FIELDS } from "../util";

/** Règles d'automatisation WhatsApp (sans dépendance serveur : testées dans tests/whatsapp-automations.test.ts). */

export const TRIGGERS = [
  { key: "message_received", label: "Un message est reçu", hint: "À chaque message d'un contact." },
  { key: "first_message", label: "Premier message d'un contact", hint: "Quand un contact écrit pour la première fois sur ce numéro." },
  { key: "keyword", label: "Le message contient un mot-clé", hint: "Par ex. « prix », « tarif », « rendez-vous »." },
  { key: "no_reply", label: "Pas de réponse après un délai", hint: "Le contact n'a pas répondu à notre dernier message (relance)." },
] as const;
export type TriggerKey = (typeof TRIGGERS)[number]["key"];

export const ACTION_TYPES = [
  { key: "reply", label: "Répondre par un message", hint: "Seulement dans les 24 h qui suivent un message du contact." },
  { key: "template", label: "Envoyer un modèle validé", hint: "Possible à tout moment (relances)." },
  { key: "status", label: "Changer le statut du prospect" },
  { key: "assign", label: "Attribuer la conversation à" },
  { key: "notify", label: "Prévenir l'équipe (cloche)" },
  { key: "pause_ai", label: "Mettre l'agent IA en pause" },
  { key: "note", label: "Ajouter un commentaire au prospect" },
] as const;
export type ActionType = (typeof ACTION_TYPES)[number]["key"];

export type AutomationAction =
  | { type: "reply"; text: string }
  | { type: "template"; template_id: string; variables: VarSpec[] }
  | { type: "status"; status: string }
  | { type: "assign"; user_id: string }
  | { type: "notify" }
  | { type: "pause_ai" }
  | { type: "note"; text: string };

export interface Automation {
  id: string;
  workspace_id: string;
  number_id: string | null;
  name: string;
  active: boolean;
  trigger: TriggerKey;
  keywords: string[];
  delay_hours: number;
  actions: AutomationAction[];
  run_count: number;
  last_run_at: string | null;
}

/** Statuts qu'une automatisation peut poser : pas « Démo » ni « Perdu », qui exigent un signal ou une objection. */
export const AUTO_STATUSES = STATUSES.filter((s) => !REQUIRED_FEEDBACK[s.key]);

export const isTrigger = (t: string): t is TriggerKey => TRIGGERS.some((x) => x.key === t);

/** Mot-clé présent dans le message (sans accents ni casse, mot ou expression entière). */
export function hasKeyword(text: string | null | undefined, keywords: string[]): boolean {
  const t = ` ${fold(text ?? "").replace(/[^a-z0-9]+/g, " ")} `;
  return keywords.some((k) => {
    const kw = fold(k).replace(/[^a-z0-9]+/g, " ").trim();
    return kw.length > 0 && t.includes(` ${kw} `);
  });
}

export function matchesInbound(rule: Pick<Automation, "active" | "trigger" | "keywords" | "number_id">, ev: { numberId: string; text: string | null; firstContact: boolean }): boolean {
  if (!rule.active || (rule.number_id && rule.number_id !== ev.numberId)) return false;
  switch (rule.trigger) {
    case "message_received":
      return true;
    case "first_message":
      return ev.firstContact;
    case "keyword":
      return hasKeyword(ev.text, rule.keywords);
    default:
      return false;
  }
}

/** Relance due : notre dernier message date de plus de `delay_hours`, sans réponse, et de moins de 30 jours de plus. */
export function noReplyDue(
  rule: Pick<Automation, "delay_hours">,
  conv: { last_direction: string | null; last_outbound_at: string | null; last_inbound_at: string | null },
  now = Date.now(),
): boolean {
  if (conv.last_direction !== "out" || !conv.last_outbound_at) return false;
  const out = new Date(conv.last_outbound_at).getTime();
  if (conv.last_inbound_at && new Date(conv.last_inbound_at).getTime() > out) return false;
  const age = now - out;
  return age >= rule.delay_hours * 3_600_000 && age <= (rule.delay_hours + 24 * 30) * 3_600_000;
}

/** Actions saisies dans le formulaire → actions valides (les incomplètes sont écartées). */
export function sanitizeActions(raw: unknown[]): AutomationAction[] {
  const out: AutomationAction[] = [];
  for (const r of raw) {
    const a = (r ?? {}) as Record<string, unknown>;
    const s = (k: string, max = 1000) => String(a[k] ?? "").trim().slice(0, max);
    switch (a.type) {
      case "reply":
        if (s("text")) out.push({ type: "reply", text: s("text", 4000) });
        break;
      case "template": {
        const vars = Array.isArray(a.variables) ? (a.variables as VarSpec[]) : [];
        if (s("template_id"))
          out.push({
            type: "template",
            template_id: s("template_id"),
            variables: vars.filter((v) => VAR_FIELDS.some((f) => f.key === v?.field)).map((v) => ({ field: v.field, text: v.field === "texte" ? String(v.text ?? "").slice(0, 200) : undefined })),
          });
        break;
      }
      case "status":
        if (AUTO_STATUSES.some((x) => x.key === a.status)) out.push({ type: "status", status: String(a.status) });
        break;
      case "assign":
        if (s("user_id")) out.push({ type: "assign", user_id: s("user_id") });
        break;
      case "notify":
      case "pause_ai":
        out.push({ type: a.type });
        break;
      case "note":
        if (s("text")) out.push({ type: "note", text: s("text", 1000) });
        break;
    }
  }
  return out.slice(0, 3);
}

export const sendsMessage = (a: AutomationAction) => a.type === "reply" || a.type === "template";
