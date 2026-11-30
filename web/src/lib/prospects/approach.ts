import "server-only";
import Anthropic from "@anthropic-ai/sdk";
import { supabaseAdmin } from "../supabase/server";
import { ROLE_BY_KEY } from "./roles";

const MODEL = process.env.ANTHROPIC_FAST_MODEL ?? "claude-haiku-4-5";

export interface ApproachInput {
  id: string;
  company: string;
  title: string;
  description: string | null;
  roles: string[];
}

/** Approche par défaut (sans IA) : l'angle du collaborateur IA FLUGIA correspondant au poste. */
export function fallbackApproach(title: string, roles: string[]) {
  const managers = roles.map((r) => ROLE_BY_KEY[r]?.manager).filter(Boolean) as string[];
  const who = managers.length ? managers.join(" et ") : "un collaborateur IA FLUGIA";
  return `Ils recrutent un(e) « ${title} » : proposer ${who} pour absorber la charge dès cette semaine, sans attendre la fin du recrutement et pour une fraction du coût d'un salaire. Demander où le poste coince aujourd'hui (volume, délais, horaires) et proposer une démo de 20 minutes.`;
}

/**
 * Rédige, pour chaque offre, l'approche commerciale à utiliser à l'appel :
 * l'accroche liée à ce que dit l'offre, le collaborateur IA FLUGIA à proposer et la question d'ouverture.
 */
export async function suggestApproaches(items: ApproachInput[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {};
  if (!items.length || !process.env.ANTHROPIC_API_KEY) return out;
  const client = new Anthropic();
  for (let i = 0; i < items.length; i += 15) {
    const batch = items.slice(i, i + 15);
    try {
      const msg = await client.messages.create({
        model: MODEL,
        max_tokens: 4000,
        system: `Tu prépares des appels de prospection pour FLUGIA, qui fournit des collaborateurs IA (marketing, service client, commercial, RH, finance, juridique, assistanat) aux entreprises.
Chaque entreprise ci-dessous publie une offre d'emploi sur un poste que FLUGIA peut prendre en charge.
Pour chaque offre, rédige en français l'approche commerciale à adopter au téléphone, en 3 phrases maximum (60 mots au plus) :
1. l'accroche, appuyée sur un élément concret de l'offre (missions, volume, outils, horaires, urgence…) ;
2. ce que le collaborateur IA FLUGIA correspondant (${Object.values(ROLE_BY_KEY).map((r) => r.manager).join(" ; ")}) peut prendre en charge tout de suite ;
3. une question d'ouverture pour engager la conversation.
Ton direct et concret, pas de formule creuse, n'invente aucun chiffre absent de l'offre.`,
        tools: [
          {
            name: "approches",
            description: "Renvoie l'approche commerciale de chaque offre.",
            input_schema: {
              type: "object",
              properties: {
                items: {
                  type: "array",
                  items: {
                    type: "object",
                    properties: { id: { type: "string" }, approach: { type: "string" } },
                    required: ["id", "approach"],
                  },
                },
              },
              required: ["items"],
            },
          },
        ],
        tool_choice: { type: "tool", name: "approches" },
        messages: [
          {
            role: "user",
            content: batch
              .map(
                (b) =>
                  `### id=${b.id}\nEntreprise : ${b.company}\nPoste : ${b.title}\nProfils FLUGIA : ${b.roles.map((r) => ROLE_BY_KEY[r]?.manager ?? r).join(", ") || "à déterminer"}\nOffre : ${(b.description ?? "").replace(/\s+/g, " ").slice(0, 1500)}`,
              )
              .join("\n\n"),
          },
        ],
      });
      const block = msg.content.find((b) => b.type === "tool_use");
      if (block?.type === "tool_use")
        for (const r of (block.input as { items: { id: string; approach: string }[] }).items ?? []) if (r.id && r.approach) out[r.id] = r.approach.trim();
    } catch (e) {
      console.error("suggestApproaches", e);
    }
  }
  return out;
}

/** Calcule et enregistre l'approche des offres données (ignore celles qui en ont déjà une). */
export async function fillApproaches(offerIds: string[]) {
  if (!offerIds.length) return 0;
  const db = supabaseAdmin();
  const { data } = await db
    .from("job_offers")
    .select("id,title,description,flugia_roles,approach,prospect_companies(name)")
    .in("id", offerIds.slice(0, 200))
    .is("approach", null);
  const items = (data ?? []).map((o) => {
    const co = o.prospect_companies as unknown as { name: string } | { name: string }[] | null;
    return { id: o.id as string, title: o.title as string, description: o.description as string | null, roles: (o.flugia_roles ?? []) as string[], company: (Array.isArray(co) ? co[0]?.name : co?.name) ?? "" };
  });
  const found = await suggestApproaches(items);
  let n = 0;
  for (const it of items) {
    const approach = found[it.id];
    if (!approach) continue;
    await db.from("job_offers").update({ approach }).eq("id", it.id);
    n++;
  }
  return n;
}
