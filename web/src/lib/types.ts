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
  persona: string | null;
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
  persona: null,
};
