import { describe, expect, it } from "vitest";
import {
  fillPlaceholders,
  fillTemplate,
  firstName,
  formatWaId,
  isStopMessage,
  isWindowOpen,
  previewOf,
  resolveVar,
  templateVarCount,
  toTemplateName,
  windowMinutesLeft,
} from "../src/lib/whatsapp/util";
import { isStatusForward } from "../src/lib/whatsapp/parse";

describe("fenêtre de 24 h", () => {
  const now = Date.parse("2026-12-09T12:00:00Z");
  it("ouverte moins de 24 h après le dernier message du contact", () => {
    expect(isWindowOpen("2026-12-08T12:30:00Z", now)).toBe(true);
    expect(windowMinutesLeft("2026-12-08T12:30:00Z", now)).toBe(30);
  });
  it("fermée après 24 h ou sans message du contact", () => {
    expect(isWindowOpen("2026-12-08T11:59:00Z", now)).toBe(false);
    expect(isWindowOpen(null, now)).toBe(false);
    expect(windowMinutesLeft(null, now)).toBe(0);
  });
});

describe("numéros", () => {
  it("affiche les numéros internationaux par groupes", () => {
    expect(formatWaId("32470123456")).toBe("+32 470 12 34 56");
    expect(formatWaId("33612345678")).toBe("+33 6 12 34 56 78");
    expect(formatWaId("212612345678")).toBe("+212 612 34 56 78");
    expect(formatWaId("4915112345678")).toBe("+4915112345678");
  });
});

describe("désinscription", () => {
  it.each(["STOP", "stop", "Stop.", "ARRÊT", "Arret svp", "désinscrire", "STOP PUB", "unsubscribe"])("« %s » est une désinscription", (t) => expect(isStopMessage(t)).toBe(true));
  it.each(["Je ne veux pas que ça s'arrête", "stoppez tout et rappelez-moi demain à 10 h pour discuter de votre offre", "Bonjour", "", null])("« %s » n'en est pas une", (t) => expect(isStopMessage(t)).toBe(false));
});

describe("modèles", () => {
  it("compte les variables et remplit l'aperçu", () => {
    expect(templateVarCount("Bonjour {{1}}, je suis {{2}} ({{1}})")).toBe(2);
    expect(templateVarCount("Sans variable")).toBe(0);
    expect(fillTemplate("Bonjour {{1}}, je suis {{ 2 }}", ["Léa", "Pierre"])).toBe("Bonjour Léa, je suis Pierre");
    expect(fillTemplate("Bonjour {{1}} et {{2}}", ["Léa"])).toBe("Bonjour Léa et {{2}}");
  });
  it("normalise le nom d'un modèle pour Meta", () => {
    expect(toTemplateName("Premier contact — Restaurants Été")).toBe("premier_contact_restaurants_ete");
  });
  it("ne laisse jamais une variable vide (Meta refuse)", () => {
    expect(resolveVar({ field: "prenom" }, { prenom: null })).toBe("Madame, Monsieur");
    expect(resolveVar({ field: "nom" }, { nom: "  Chez   Léa " })).toBe("Chez Léa");
    expect(resolveVar({ field: "texte", text: "" }, {})).toBe("-");
    expect(resolveVar({ field: "texte", text: "offre de janvier" }, {})).toBe("offre de janvier");
  });
  it("remplace les champs d'une réponse automatique", () => {
    expect(fillPlaceholders("Bonjour {prenom}, merci ({nom}, {ville})", { prenom: "Léa", nom: "Chez Léa", ville: null })).toBe("Bonjour Léa, merci (Chez Léa, votre ville)");
  });
  it("déduit un prénom plausible", () => {
    expect(firstName("léa dupont")).toBe("Léa");
    expect(firstName("+32 470")).toBeNull();
    expect(firstName(null)).toBeNull();
  });
});

describe("aperçu et statuts", () => {
  it("résume le contenu d'un message", () => {
    expect(previewOf("image", "Notre menu")).toBe("📷 Photo · Notre menu");
    expect(previewOf("audio", null)).toBe("🎤 Message vocal");
    expect(previewOf("text", "  Bonjour \n  ")).toBe("Bonjour");
  });
  it("un statut ne recule jamais (lu puis distribué = reste lu)", () => {
    expect(isStatusForward("sent", "delivered")).toBe(true);
    expect(isStatusForward("read", "delivered")).toBe(false);
    expect(isStatusForward("delivered", "failed")).toBe(true);
  });
});
