import { z } from "zod";

/** Segment de transcription diarisé. rep = commercial, prospect = interlocuteur. */
export const Segment = z.object({
  speaker: z.enum(["rep", "prospect"]),
  start: z.number(),
  end: z.number(),
  text: z.string(),
});
export type Segment = z.infer<typeof Segment>;

export const Moment = z.object({
  kind: z.enum(["objection", "signal", "coaching"]),
  category: z.string().describe("Ex. 'Prix / Budget', 'Timing', 'Budget confirmé', 'Urgence exprimée'"),
  at_sec: z.number().int(),
  handled: z.boolean().describe("Objection bien traitée / signal saisi"),
  prospect_quote: z.string().optional(),
  rep_quote: z.string().optional(),
});
export type Moment = z.infer<typeof Moment>;

export const CoachingAxis = z.object({
  title: z.string().describe("Ce qu'il faut faire, à l'impératif"),
  category: z.string(),
  at_sec: z.number().int(),
  diagnosis: z.string().describe("Ce qui s'est passé, en une phrase"),
  prospect_quote: z.string(),
  rep_quote: z.string(),
  try_phrase: z.string().describe("Phrase prête à dire la prochaine fois"),
});
export type CoachingAxis = z.infer<typeof CoachingAxis>;

export const AnalysisResult = z.object({
  call_type: z.string().nullable().optional().describe("Type d'appel, choisi exactement dans la liste fournie"),
  title: z.string(),
  prospect_name: z.string().nullable(),
  prospect_company: z.string().nullable(),
  outcome: z.enum(["won", "lost", "uncertain"]),
  verdict: z.enum(["not_ready", "avoidable", "uncertain", "close", "clear"]),
  verdict_reason: z.string(),
  key_points: z.array(z.string()).min(3).max(6),
  detailed_summary: z.array(
    z.object({ heading: z.string(), bullets: z.array(z.string()) }),
  ),
  next_steps: z.object({ rep: z.array(z.string()), prospect: z.array(z.string()) }),
  chapters: z.array(z.object({ title: z.string(), start: z.number().int() })),
  moments: z.array(Moment),
  priority: z.object({ title: z.string(), detail: z.string() }),
  coaching: z.array(CoachingAxis).max(5),
  lost_reason: z.string().nullable(),
});
export type AnalysisResult = z.infer<typeof AnalysisResult>;

export const FollowUpKit = z.object({
  email_subject: z.string(),
  email_body: z.string(),
  short_message: z.string(),
  promises: z.array(z.string()),
});
export type FollowUpKit = z.infer<typeof FollowUpKit>;

export const VERDICT_SCALE = [
  { key: "not_ready", label: "Pas prêt" },
  { key: "avoidable", label: "Évitable" },
  { key: "uncertain", label: "Incertain" },
  { key: "close", label: "Sur le fil" },
  { key: "clear", label: "Net" },
] as const;
