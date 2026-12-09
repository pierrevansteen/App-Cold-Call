import type { AnalysisResult, FollowUpKit, Segment } from "./analysis/schema";

export type Role = "owner" | "admin" | "member";
export type CallStatus = "recording" | "uploaded" | "transcribing" | "analyzing" | "ready" | "failed";

export interface Workspace {
  id: string;
  name: string;
  logo_url: string | null;
  plan: "trial" | "pro" | "team";
  trial_calls_limit: number;
  subscription_status: string | null;
}

export interface Member {
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
}

export interface AiSettings {
  analysis_language: "fr" | "en" | "es" | "nl";
  industry: string | null;
  offers: string | null;
  target_companies: string[];
  target_roles: string[];
  company_context: string | null;
  glossary: string | null;
  objection_taxonomy: string[];
  /** Types de signaux d'achat proposés quand un prospect passe en « Démo ». */
  signal_taxonomy: string[];
  /** Objectifs proposés quand un commercial rédige un message avec l'IA (introduire FLUGIA, confirmer un RDV…). */
  message_goals: string[];
  persona: string | null;
  call_types: string[];
}

export interface NextStep {
  id: string;
  side: "rep" | "prospect";
  text: string;
  done: boolean;
}

export interface Call {
  id: string;
  workspace_id: string;
  title: string;
  prospect_name: string | null;
  prospect_company: string | null;
  platform: "meet" | "teams" | "zoom" | "upload" | "other" | null;
  started_at: string;
  duration_sec: number | null;
  status: CallStatus;
  is_example: boolean;
  /** Type d'appel (Vente, Support client…). null = pas encore déterminé. */
  call_type: string | null;
  outcome: AnalysisResult["outcome"] | null;
  verdict: AnalysisResult["verdict"] | null;
  verdict_reason: string | null;
  talk_ratio_rep: number | null;
  transcript: Segment[] | null;
  analysis: AnalysisResult | null;
  follow_up: FollowUpKit | null;
  audio_url?: string | null;
  next_steps?: NextStep[];
}

export interface Viewer {
  user_id: string;
  full_name: string;
  email: string;
  role: Role;
  workspace: Workspace;
  workspaces: Pick<Workspace, "id" | "name">[];
  /** Numéro WhatsApp connecté par l'utilisateur (« +32470123456 »), ou null. */
  whatsapp: string | null;
  /** WhatsApp Business (API Meta) : au moins un numéro accessible, et conversations non lues. */
  wa: { enabled: boolean; unread: number };
}

/** Type d'appel réservé : seuls ces appels alimentent les analytics commerciales. */
export const SALES_CALL_TYPE = "Vente";
export const DEFAULT_CALL_TYPES = [SALES_CALL_TYPE, "Support client", "Interne", "Collaboration", "Autre"] as const;
/** Les appels sans type (antérieurs à la fonctionnalité) sont considérés comme des ventes. */
export const isSalesCall = (c: Pick<Call, "call_type">) => (c.call_type ?? SALES_CALL_TYPE) === SALES_CALL_TYPE;
/** Liste des types d'un espace : « Vente » toujours en tête, sans doublon. */
export function normalizeCallTypes(list: string[] | null | undefined): string[] {
  const out = [SALES_CALL_TYPE];
  for (const t of list ?? []) {
    const x = t.trim().slice(0, 40);
    if (x && !out.some((o) => o.toLowerCase() === x.toLowerCase())) out.push(x);
  }
  return out;
}

export const DEFAULT_AI_SETTINGS: AiSettings = {
  analysis_language: "fr",
  industry: null,
  offers: null,
  target_companies: [],
  target_roles: [],
  company_context: null,
  glossary: null,
  objection_taxonomy: ["Prix / Budget", "Timing", "Besoin pas clair", "Concurrence", "Validation interne", "Confiance"],
  message_goals: ["Introduire FLUGIA", "Confirmer un rendez-vous", "Proposer une démo", "Relancer après un appel", "Relancer sans réponse", "Envoyer une documentation", "Remercier après un échange", "Reprendre contact"],
  signal_taxonomy: ["Besoin confirmé", "Budget disponible", "Décideur impliqué", "Date de démarrage fixée", "Demande de prix / devis", "Demande de démo", "Intérêt pour une fonctionnalité", "Insatisfait de la solution actuelle"],
  persona: null,
  call_types: [...DEFAULT_CALL_TYPES],
};
