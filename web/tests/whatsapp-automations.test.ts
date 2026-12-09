import { describe, expect, it } from "vitest";
import { AUTO_STATUSES, hasKeyword, matchesInbound, noReplyDue, sanitizeActions } from "../src/lib/whatsapp/automations/rules";

const rule = (patch = {}) => ({ active: true, trigger: "message_received" as const, keywords: [] as string[], number_id: null as string | null, ...patch });

describe("déclencheurs", () => {
  it("mots-clés sans accents ni casse, mots entiers", () => {
    expect(hasKeyword("Quel est le PRIX ?", ["prix"])).toBe(true);
    expect(hasKeyword("Je voudrais un devis svp", ["tarif", "devis"])).toBe(true);
    expect(hasKeyword("On peut fixer un rendez-vous ?", ["rendez vous"])).toBe(true);
    expect(hasKeyword("Le coût ?", ["cout"])).toBe(true);
    expect(hasKeyword("C'est imprimé", ["prime"])).toBe(false);
    expect(hasKeyword(null, ["prix"])).toBe(false);
  });
  it("règle par numéro, active, premier message", () => {
    const ev = { numberId: "n1", text: "Bonjour", firstContact: false };
    expect(matchesInbound(rule(), ev)).toBe(true);
    expect(matchesInbound(rule({ active: false }), ev)).toBe(false);
    expect(matchesInbound(rule({ number_id: "n2" }), ev)).toBe(false);
    expect(matchesInbound(rule({ trigger: "first_message" }), ev)).toBe(false);
    expect(matchesInbound(rule({ trigger: "first_message" }), { ...ev, firstContact: true })).toBe(true);
    expect(matchesInbound(rule({ trigger: "keyword", keywords: ["bonjour"] }), ev)).toBe(true);
    expect(matchesInbound(rule({ trigger: "no_reply" }), ev)).toBe(false);
  });
});

describe("relance sans réponse", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  const conv = (outAgoH: number, inAgoH: number | null) => ({
    last_direction: inAgoH !== null && inAgoH < outAgoH ? "in" : "out",
    last_outbound_at: new Date(now - outAgoH * 3_600_000).toISOString(),
    last_inbound_at: inAgoH === null ? null : new Date(now - inAgoH * 3_600_000).toISOString(),
  });
  it("après le délai, si le contact n'a pas répondu", () => {
    expect(noReplyDue({ delay_hours: 72 }, conv(80, null), now)).toBe(true);
    expect(noReplyDue({ delay_hours: 72 }, conv(80, 100), now)).toBe(true);
  });
  it("pas avant le délai, pas s'il a répondu, pas au-delà de 30 jours de plus", () => {
    expect(noReplyDue({ delay_hours: 72 }, conv(10, null), now)).toBe(false);
    expect(noReplyDue({ delay_hours: 72 }, conv(80, 5), now)).toBe(false);
    expect(noReplyDue({ delay_hours: 72 }, conv(72 + 24 * 31, null), now)).toBe(false);
  });
});

describe("actions saisies", () => {
  it("garde les actions complètes (3 max.) et écarte le reste", () => {
    const out = sanitizeActions([
      { type: "reply", text: "  Merci !  " },
      { type: "reply", text: "" },
      { type: "status", status: "meeting" }, // « Démo » exige un signal d'achat : refusé
      { type: "status", status: "in_progress" },
      { type: "notify" },
    ]);
    expect(out).toEqual([{ type: "reply", text: "Merci !" }, { type: "status", status: "in_progress" }, { type: "notify" }]);
  });
  it("modèle : variables connues seulement, texte fixe conservé", () => {
    expect(sanitizeActions([{ type: "template", template_id: "t1", variables: [{ field: "prenom" }, { field: "pirate" }, { field: "texte", text: "janvier" }] }])).toEqual([
      { type: "template", template_id: "t1", variables: [{ field: "prenom", text: undefined }, { field: "texte", text: "janvier" }] },
    ]);
  });
  it("aucun statut exigeant un signal ou une objection", () => {
    expect(AUTO_STATUSES.map((s) => s.key)).not.toContain("meeting");
    expect(AUTO_STATUSES.map((s) => s.key)).not.toContain("lost");
  });
});
