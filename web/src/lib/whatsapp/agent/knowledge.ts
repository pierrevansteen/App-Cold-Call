import { fold } from "../util";

/**
 * Recherche dans la base de connaissances de l'agent : les documents sont découpés en passages et classés par mots
 * communs avec la question (sans accents ni mots vides). Pas d'embeddings : rapide, gratuit et suffisant pour
 * quelques dizaines de pages (FAQ, tarifs, process).
 */

export type KnowledgeDoc = { title: string; content: string };

const STOP = new Set(
  "a au aux avec ce ces cette dans de des du elle en et est etre il ils je la le les leur lui ma mais me mes moi mon ne nos notre nous on ou par pas pour qu que qui sa se ses son sur ta te tes toi ton tu un une vos votre vous y the and for you are is to of it in on what how can est-ce bonjour merci svp oui non sont quel quels quelle quelles avez etes ont cest suis aussi tres plus bien".split(" "),
);

export function tokens(text: string): string[] {
  return fold(text)
    .split(/[^a-z0-9]+/)
    .filter((w) => w.length > 2 && !STOP.has(w))
    .map((w) => (w.length > 5 ? w.replace(/(s|x)$/, "") : w)); // pluriels simples
}

/** Passages d'environ `size` caractères, coupés aux paragraphes puis aux phrases. */
export function chunk(doc: KnowledgeDoc, size = 900): string[] {
  const paras = doc.content.split(/\n\s*\n/).map((p) => p.trim()).filter(Boolean);
  const out: string[] = [];
  let cur = "";
  const push = () => {
    if (cur.trim()) out.push(`${doc.title} — ${cur.trim()}`);
    cur = "";
  };
  for (const p of paras) {
    const pieces = p.length > size ? (p.match(/[^.!?\n]+[.!?]?\s*/g) ?? [p]) : [p];
    for (const piece of pieces) {
      if ((cur + "\n" + piece).length > size) push();
      cur += (cur ? "\n" : "") + piece.trim();
    }
  }
  push();
  return out;
}

/** Les `k` passages les plus proches de la question (aucun si rien ne correspond). */
export function retrieve(question: string, docs: KnowledgeDoc[], k = 4): string[] {
  const q = new Set(tokens(question));
  if (!q.size) return [];
  const scored = docs.flatMap((d) => {
    const titleWords = new Set(tokens(d.title));
    return chunk(d).map((text) => {
      const words = tokens(text);
      const counts = new Map<string, number>();
      for (const w of words) counts.set(w, (counts.get(w) ?? 0) + 1);
      let score = 0;
      for (const w of q) {
        const c = counts.get(w) ?? 0;
        if (c) score += 1 + Math.log(c);
        if (titleWords.has(w)) score += 0.5;
      }
      return { text, score: score / Math.sqrt(1 + words.length / 80) };
    });
  });
  return scored
    .filter((s) => s.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, k)
    .map((s) => s.text);
}
