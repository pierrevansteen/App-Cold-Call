import { describe, expect, it } from "vitest";
import { keywordsFor, rolesForTitle, titleMatches } from "../src/lib/prospects/roles";
import { detectLanguage, industryFromNaf, looksLikeAgency, sizeFromTranche } from "../src/lib/prospects/taxonomy";
import { companyKey, offerMatches, type Watchlist } from "../src/lib/prospects/filter";

const wl = (patch: Partial<Watchlist> = {}): Watchlist => ({
  id: "w1",
  workspace_id: "ws",
  name: "Test",
  roles: ["service_client"],
  keywords: [],
  countries: ["be", "fr"],
  languages: [],
  industries: [],
  sizes: [],
  include_unknown: true,
  exclude_agencies: true,
  active: true,
  last_run_at: null,
  last_run_new: null,
  last_error: null,
  ...patch,
});
const facts = { country: "be", language: "fr", industry: "horeca", size: "10-49", isAgency: false, roles: ["service_client"], keywordHit: false };

describe("intitulés de poste", () => {
  it("reconnaît un poste malgré le genre, la casse et les accents", () => {
    expect(titleMatches("Chargée de Clientèle H/F - CDI", "chargé de clientèle")).toBe(true);
    expect(titleMatches("Réceptionniste polyvalent(e)", "réceptionniste")).toBe(true);
    expect(titleMatches("Directeur commercial", "assistant commercial")).toBe(false);
  });
  it("associe un intitulé aux profils FLUGIA", () => {
    expect(rolesForTitle("Comptable confirmé (H/F)")).toContain("finance");
    expect(rolesForTitle("Klantenservice medewerker NL/FR")).toContain("service_client");
    expect(rolesForTitle("Développeur Java")).toEqual([]);
  });
  it("adapte les mots-clés aux langues du pays", () => {
    const be = keywordsFor(["finance"], ["gestionnaire de paie"], "be");
    expect(be).toContain("boekhouder");
    expect(be).toContain("comptable");
    expect(be).toContain("gestionnaire de paie");
    expect(keywordsFor(["finance"], [], "fr")).not.toContain("boekhouder");
  });
});

describe("référentiels", () => {
  it("convertit NAF et tranches d'effectif", () => {
    expect(industryFromNaf("56.10A")).toBe("horeca");
    expect(industryFromNaf("62")).toBe("tech");
    expect(sizeFromTranche("10 à 19 salariés")).toBe("10-49");
    expect(sizeFromTranche("0 salarié")).toBe("0-9");
    expect(sizeFromTranche("10 000 salariés et plus")).toBe("1000+");
    expect(sizeFromTranche(null)).toBeNull();
  });
  it("repère les agences d'intérim", () => {
    expect(looksLikeAgency("Randstad Belgium")).toBe(true);
    expect(looksLikeAgency("Boulangerie Dupont", "78.20Z")).toBe(true);
    expect(looksLikeAgency("Criteo")).toBe(false);
  });
  it("détecte la langue d'une offre", () => {
    expect(detectLanguage("Nous recherchons pour notre équipe une personne pour le poste de réceptionniste avec vous")).toBe("fr");
    expect(detectLanguage("Voor onze vestiging zoeken wij een receptionist met een goede kennis van het Frans en je bent")).toBe("nl");
    expect(detectLanguage("We are looking for a receptionist to join our team and you will")).toBe("en");
  });
  it("dédoublonne les noms d'entreprise", () => {
    expect(companyKey("ACME SA")).toBe(companyKey("Acme s.a."));
    expect(companyKey("Café du Parc SRL")).toBe("cafe du parc");
  });
});

describe("filtres des listes suivies", () => {
  it("garde une offre qui correspond", () => expect(offerMatches(wl(), facts)).toBe(true));
  it("écarte agences, pays, profils et listes en pause", () => {
    expect(offerMatches(wl(), { ...facts, isAgency: true })).toBe(false);
    expect(offerMatches(wl({ countries: ["fr"] }), facts)).toBe(false);
    expect(offerMatches(wl({ roles: ["finance"] }), facts)).toBe(false);
    expect(offerMatches(wl({ active: false }), facts)).toBe(false);
  });
  it("accepte un mot-clé personnalisé sans profil", () => {
    expect(offerMatches(wl({ roles: [] }), { ...facts, roles: [], keywordHit: true })).toBe(true);
  });
  it("filtre langue, secteur et taille, inconnus compris selon l'option", () => {
    expect(offerMatches(wl({ languages: ["nl"] }), facts)).toBe(false);
    expect(offerMatches(wl({ industries: ["horeca"], sizes: ["10-49"] }), facts)).toBe(true);
    expect(offerMatches(wl({ sizes: ["250-999"] }), facts)).toBe(false);
    expect(offerMatches(wl({ sizes: ["250-999"] }), { ...facts, size: null })).toBe(true);
    expect(offerMatches(wl({ sizes: ["250-999"], include_unknown: false }), { ...facts, size: null })).toBe(false);
  });
});
