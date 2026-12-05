import { describe, expect, it } from "vitest";
import { CONNECTORS, DEFAULT_ORDER, DISCOVERY_PROVIDERS, dailyAllowance, isQuotaMessage } from "../src/lib/prospects/maps/connectors-meta";

describe("dailyAllowance", () => {
  it("étale l'offre gratuite sur les jours restants", () => {
    expect(dailyAllowance(4900, 0, 0, 30)).toBe(164); // Bright Data, début de mois de 30 jours
    expect(dailyAllowance(240, 0, 0, 30)).toBe(8); // SerpApi
    expect(dailyAllowance(20, 0, 0, 30)).toBe(1); // GMaps Extractor : 1 requête par jour
  });
  it("décompte ce qui a déjà été utilisé aujourd'hui", () => {
    expect(dailyAllowance(240, 5, 5, 30)).toBe(3);
    expect(dailyAllowance(240, 8, 8, 30)).toBe(0);
  });
  it("reporte sur les jours suivants ce qui n'a pas été utilisé", () => {
    expect(dailyAllowance(240, 0, 0, 10)).toBe(24);
  });
  it("ne dépasse jamais le reste du mois", () => {
    expect(dailyAllowance(240, 240, 0, 3)).toBe(0);
    expect(dailyAllowance(240, 239, 0, 1)).toBe(1);
  });
});

describe("connecteurs", () => {
  it("restent sous les plafonds des offres gratuites", () => {
    expect(CONNECTORS.serpapi.monthly).toBeLessThanOrEqual(250);
    expect(CONNECTORS.brightdata.monthly).toBeLessThanOrEqual(5000);
    expect(CONNECTORS.gmapsextractor.monthly).toBeLessThanOrEqual(20);
    expect(CONNECTORS.octoparse.monthly).toBeLessThanOrEqual(2000);
    expect(CONNECTORS.crawlbrulee.monthly).toBeLessThanOrEqual(750);
  });
  it("l'ordre par défaut couvre tous les connecteurs de découverte", () => {
    expect([...DEFAULT_ORDER].sort()).toEqual([...DISCOVERY_PROVIDERS].sort());
  });
});

describe("isQuotaMessage", () => {
  it("reconnaît un quota épuisé (bascule sur le connecteur suivant)", () => {
    expect(isQuotaMessage("SerpApi 429 : Your account has run out of searches.")).toBe(true);
    expect(isQuotaMessage("Bright Data 402 : insufficient balance")).toBe(true);
    expect(isQuotaMessage("Google 429 : RESOURCE_EXHAUSTED")).toBe(true);
  });
  it("ne confond pas une panne avec un quota", () => {
    expect(isQuotaMessage("Octoparse 401 : invalid api key")).toBe(false);
    expect(isQuotaMessage("Bright Data 500 : Internal server error")).toBe(false);
  });
});
