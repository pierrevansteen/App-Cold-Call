import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { INDUSTRIES, SIZES } from "./taxonomy";

const MODEL = process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-4-5";

export interface CompanyGuess {
  industry: string | null;
  size: string | null;
  is_agency: boolean;
}

/**
 * Complète secteur, taille et « cabinet de recrutement ? » pour les entreprises sans données officielles
 * (offres Adzuna), à partir du nom et d'un extrait d'offre. La taille n'est donnée que si l'IA la connaît.
 */
/** Classe les entreprises par lots de 40, 4 lots à la fois ; s'arrête de lancer des lots après `deadline`. */
export async function classifyCompanies(items: { key: string; name: string; sample: string }[], opts: { deadline?: number } = {}): Promise<Record<string, CompanyGuess>> {
  if (!items.length || !process.env.ANTHROPIC_API_KEY) return {};
  const client = new Anthropic();
  const out: Record<string, CompanyGuess> = {};
  const batches: (typeof items)[] = [];
  for (let i = 0; i < items.length; i += 40) batches.push(items.slice(i, i + 40));
  const one = async (batch: typeof items) => {
    if (opts.deadline && Date.now() > opts.deadline) return;
    try {
      const msg = await client.messages.create({
        model: MODEL,
        max_tokens: 4000,
        system: `Tu classes des entreprises européennes qui publient des offres d'emploi.
Pour chacune : secteur parmi ${INDUSTRIES.map((x) => x.key).join(", ")} ;
taille (effectif) parmi ${SIZES.map((s) => s.key).join(", ")} UNIQUEMENT si tu connais l'entreprise, sinon null ;
is_agency = true si c'est un cabinet de recrutement, une agence d'intérim ou un job board qui recrute pour un client.
N'invente rien : en cas de doute, secteur le plus probable d'après l'offre, taille null.`,
        tools: [
          {
            name: "classement",
            description: "Renvoie le classement de chaque entreprise.",
            input_schema: {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: {
                      key: { type: "string" },
                      industry: { type: "string", enum: INDUSTRIES.map((x) => x.key) },
                      size: { type: ["string", "null"], enum: [...SIZES.map((s) => s.key), null] },
                      is_agency: { type: "boolean" },
                    },
                    required: ["key", "industry", "size", "is_agency"],
                  },
                },
              },
              required: ["items"],
            },
          },
        ],
        tool_choice: { type: "tool", name: "classement" },
        messages: [
          {
            role: "user",
            content: batch.map((b) => `- key=${b.key} | ${b.name} | ${b.sample.slice(0, 280)}`).join("\n"),
          },
        ],
      });
      const block = msg.content.find((b) => b.type === "tool_use");
      if (block?.type === "tool_use") {
        for (const r of (block.input as { items: (CompanyGuess & { key: string })[] }).items ?? [])
          out[r.key] = { industry: r.industry ?? null, size: r.size ?? null, is_agency: !!r.is_agency };
      }
    } catch (e) {
      console.error("classifyCompanies", e);
    }
  };
  for (let i = 0; i < batches.length; i += 4) await Promise.all(batches.slice(i, i + 4).map(one));
  return out;
}
