import Anthropic from "@anthropic-ai/sdk";
import { zodToJsonSchema } from "zod-to-json-schema";
import type { ZodTypeAny, z } from "zod";
import { AnalysisResult, FollowUpKit, type Segment } from "./schema";
import { clampAnalysis, duration, formatTranscript } from "./derive";
import { SALES_CALL_TYPE, type AiSettings } from "../types";

const MODEL = process.env.ANTHROPIC_MODEL ?? "claude-sonnet-4-5";
const LANG: Record<string, string> = { fr: "français", en: "anglais", es: "espagnol", nl: "néerlandais" };

export function contextBlock(s: AiSettings): string {
  const lines = [
    s.industry && `Secteur : ${s.industry}`,
    s.offers && `Offres : ${s.offers}`,
    s.target_companies.length && `Entreprises visées : ${s.target_companies.join(", ")}`,
    s.target_roles.length && `Interlocuteurs : ${s.target_roles.join(", ")}`,
    s.company_context && `Contexte : ${s.company_context}`,
    s.persona && `Persona cible : ${s.persona}`,
    s.glossary && `Glossaire : ${s.glossary}`,
    `Catégories d'objections reconnues : ${s.objection_taxonomy.join(", ")}`,
  ].filter(Boolean);
  return lines.join("\n");
}

const SYSTEM = (s: AiSettings) => `Tu es un coach commercial senior. Tu analyses la transcription d'un appel de vente
entre un COMMERCIAL (l'utilisateur) et un PROSPECT. Tu écris en ${LANG[s.analysis_language] ?? "français"},
de façon concrète, sans jargon, en citant les mots réels de l'appel.

Contexte de l'entreprise du commercial :
${contextBlock(s)}

Règles :
- outcome : "won" si un engagement ferme est pris (paiement, signature, accord explicite), "lost" si refus ou report sans date, sinon "uncertain".
- verdict : clear (gagné net) / close (gagné de justesse) / uncertain / avoidable (perdu mais rattrapable) / not_ready (prospect pas prêt, perte non imputable).
- moments : toutes les objections (catégorie issue de la liste fournie) et tous les signaux d'achat (Budget confirmé, Urgence exprimée, Projection, Question sur la mise en place, Comparaison positive à un concurrent…), avec l'horodatage en secondes, handled = bien traité / saisi.
- coaching : 1 à 3 axes, les plus impactants, chacun avec les citations exactes et une phrase à essayer prête à dire.
- priority : l'unique chose à faire au prochain appel.
- chapters : 5 à 10 chapitres titrés couvrant tout l'appel.
- next_steps : actions concrètes, séparées entre commercial et prospect.
- N'invente aucun fait absent de la transcription.`;

async function callTool<T extends ZodTypeAny>(
  name: string,
  schema: T,
  system: string,
  user: string,
  maxTokens = 8000,
): Promise<z.infer<T>> {
  const client = new Anthropic();
  const input_schema = zodToJsonSchema(schema, { $refStrategy: "none" }) as Anthropic.Tool.InputSchema;
  const msg = await client.messages.create({
    model: MODEL,
    max_tokens: maxTokens,
    system,
    tools: [{ name, description: "Renvoie le résultat structuré.", input_schema }],
    tool_choice: { type: "tool", name },
    messages: [{ role: "user", content: user }],
  });
  const block = msg.content.find((b) => b.type === "tool_use");
  if (!block || block.type !== "tool_use") throw new Error("Réponse IA sans résultat structuré");
  return schema.parse(block.input);
}

export async function analyzeCall(segments: Segment[], settings: AiSettings, callType?: string | null): Promise<AnalysisResult> {
  const typeRule = callType
    ? `\n\nType d'appel indiqué par l'utilisateur : « ${callType} ». Renvoie call_type = « ${callType} ».${
        callType === SALES_CALL_TYPE ? "" : " Ce n'est pas un appel de vente : ne force pas d'objections ni de signaux d'achat, n'en relève que s'il y en a vraiment, et oriente le coaching sur la qualité de l'échange."
      }`
    : `\n\nDétermine call_type parmi exactement : ${settings.call_types.join(", ")}. « ${SALES_CALL_TYPE} » uniquement s'il s'agit d'un appel commercial (prospection, découverte, démo, négociation, closing). Si ce n'est pas une vente, ne force pas d'objections ni de signaux d'achat.`;
  const result = await callTool(
    "call_analysis",
    AnalysisResult,
    SYSTEM(settings) + typeRule,
    `Transcription horodatée :\n\n${formatTranscript(segments)}`,
    12000,
  );
  return clampAnalysis(result, duration(segments));
}

export async function generateFollowUp(
  segments: Segment[],
  analysis: AnalysisResult,
  settings: AiSettings,
): Promise<FollowUpKit> {
  return callTool(
    "follow_up_kit",
    FollowUpKit,
    `Tu rédiges le suivi d'un appel commercial en ${LANG[settings.analysis_language] ?? "français"}, au nom du commercial.
Ton : chaleureux, direct, court. Reprends les mots du prospect, rappelle les prochaines étapes datées, une seule demande claire.
promises : ce que le commercial a promis pendant l'appel.
Contexte : ${contextBlock(settings)}`,
    `Résumé : ${analysis.key_points.join(" ; ")}\nÉtapes : ${JSON.stringify(analysis.next_steps)}\n\nTranscription :\n${formatTranscript(segments)}`,
    3000,
  );
}
