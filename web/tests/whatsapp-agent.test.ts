import { describe, expect, it } from "vitest";
import { buildAgentSystem, buildTranscript, parseAgentReply } from "../src/lib/whatsapp/agent/prompt";
import { chunk, retrieve, tokens } from "../src/lib/whatsapp/agent/knowledge";
import { agentActiveNow, brusselsClock, isOfficeOpen } from "../src/lib/whatsapp/agent/schedule";
import { median, responseDelays } from "../src/lib/whatsapp/analytics";

describe("réponse de l'agent", () => {
  it("détecte le passage à un humain et sa raison", () => {
    expect(parseAgentReply("[[HUMAIN: demande de remise]]")).toEqual({ handoff: true, reason: "demande de remise", text: "" });
    expect(parseAgentReply("Je regarde ça [[humain]]")).toMatchObject({ handoff: true, reason: null });
  });
  it("nettoie le texte et traite une réponse vide comme un passage de main", () => {
    expect(parseAgentReply("Réponse : « Bonjour Léa, oui bien sûr ! »").text).toBe("Bonjour Léa, oui bien sûr !");
    expect(parseAgentReply("   ")).toMatchObject({ handoff: true, reason: "réponse vide" });
  });
  it("construit les consignes avec le contexte, la fiche et la base de connaissances", () => {
    const sys = buildAgentSystem({
      mode: "auto",
      company: "FLUGIA",
      companyContext: "Offres : employés IA",
      instructions: "Vouvoie toujours.",
      prospect: { details: ["Chez Léa", "Restaurant", "Namur"], status: "Contacté", notes: ["Demande de démo"] },
      knowledge: ["Tarifs — à partir de 99 € par mois"],
    });
    expect(sys).toContain("FLUGIA");
    expect(sys).toContain("[[HUMAIN");
    expect(sys).toContain("Vouvoie toujours.");
    expect(sys).toContain("Chez Léa · Restaurant · Namur");
    expect(sys).toContain("[1] Tarifs");
    const draft = buildAgentSystem({ mode: "draft", company: "FLUGIA", companyContext: "", instructions: null, prospect: null, knowledge: [], senderName: "Pierre" });
    expect(draft).not.toContain("[[HUMAIN");
    expect(draft).toContain("relu puis envoyé par Pierre");
  });
  it("met la conversation dans l'ordre, prospect et nous", () => {
    expect(buildTranscript([{ from: "nous", text: "Bonjour !" }, { from: "prospect", text: "Quel prix ?\n" }])).toContain("Nous : Bonjour !\nProspect : Quel prix ?");
  });
});

describe("base de connaissances", () => {
  const docs = [
    { title: "Tarifs", content: "L'offre Starter coûte 99 € par mois.\n\nL'offre Pro coûte 299 € par mois, avec trois employés IA." },
    { title: "Horaires", content: "Le support répond du lundi au vendredi, de 9 h à 18 h." },
  ];
  it("ignore accents, casse et mots vides", () => {
    expect(tokens("Quels sont les TARIFS de l'offre ?")).toEqual(["tarif", "offre"]);
  });
  it("retrouve le passage le plus proche de la question", () => {
    expect(retrieve("C'est combien l'offre pro ?", docs)[0]).toContain("299 €");
    expect(retrieve("Vous êtes ouverts le samedi ? quels horaires", docs)[0]).toContain("lundi au vendredi");
    expect(retrieve("bonjour", docs)).toEqual([]);
  });
  it("découpe les longs documents en passages titrés", () => {
    const parts = chunk({ title: "FAQ", content: "Phrase. ".repeat(400) }, 300);
    expect(parts.length).toBeGreaterThan(5);
    expect(parts.every((p) => p.startsWith("FAQ — ") && p.length < 360)).toBe(true);
  });
});

describe("horaires de l'agent (Bruxelles)", () => {
  const s = { ai_schedule: "outside_hours" as const, ai_hours_start: 9, ai_hours_end: 18, ai_days: [1, 2, 3, 4, 5] };
  it("lit l'heure de Bruxelles (hiver UTC+1)", () => {
    expect(brusselsClock(new Date("2026-12-09T08:30:00Z"))).toEqual({ day: 3, hour: 9 });
  });
  it("en dehors des heures de bureau seulement", () => {
    expect(isOfficeOpen(s, new Date("2026-12-09T10:00:00Z"))).toBe(true); // mercredi 11 h
    expect(agentActiveNow(s, new Date("2026-12-09T10:00:00Z"))).toBe(false);
    expect(agentActiveNow(s, new Date("2026-12-09T20:00:00Z"))).toBe(true); // mercredi 21 h
    expect(agentActiveNow(s, new Date("2026-12-12T10:00:00Z"))).toBe(true); // samedi
    expect(agentActiveNow({ ...s, ai_schedule: "always" }, new Date("2026-12-09T10:00:00Z"))).toBe(true);
  });
});

describe("délais de réponse (Analytics)", () => {
  it("mesure le temps entre un message reçu et notre réponse", () => {
    const d = responseDelays([
      { conversation_id: "a", direction: "in", created_at: "2026-12-09T10:00:00Z" },
      { conversation_id: "a", direction: "in", created_at: "2026-12-09T10:05:00Z" },
      { conversation_id: "a", direction: "out", created_at: "2026-12-09T10:20:00Z" },
      { conversation_id: "b", direction: "out", created_at: "2026-12-09T09:00:00Z" },
      { conversation_id: "b", direction: "in", created_at: "2026-12-09T11:00:00Z" },
      { conversation_id: "b", direction: "out", created_at: "2026-12-09T11:02:00Z" },
    ]);
    expect(d.sort()).toEqual([2, 20]);
    expect(median([5, 1, 3])).toBe(3);
    expect(median([])).toBeNull();
  });
});
