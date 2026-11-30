import { afterEach, describe, expect, it, vi } from "vitest";
import { bumpJoobleUsage, isJoobleCountry, joobleUsedToday, parseJoobleKeys, searchJooble } from "../src/lib/prospects/sources";

const today = new Date().toISOString().slice(0, 10);

describe("Jooble", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lit les clés par pays et ignore le reste", () => {
    expect(parseJoobleKeys(null)).toEqual({});
    expect(parseJoobleKeys("pas du json")).toEqual({});
    expect(parseJoobleKeys(JSON.stringify({ fr: "cle-fr-123456", be: "cle-be-123456", de: "x", lu: 3 }))).toEqual({ fr: "cle-fr-123456", be: "cle-be-123456" });
    expect(isJoobleCountry("lu")).toBe(true);
    expect(isJoobleCountry("de")).toBe(false);
  });

  it("compte les requêtes du jour et repart à zéro le lendemain", () => {
    expect(joobleUsedToday({ fr: { day: "2020-01-01", count: 99 } }, "fr")).toBe(0);
    const u = bumpJoobleUsage(bumpJoobleUsage({ fr: { day: "2020-01-01", count: 99 } }, "fr"), "fr");
    expect(u.fr).toEqual({ day: today, count: 2 });
    expect(joobleUsedToday(bumpJoobleUsage(u, "be", 5), "be")).toBe(5);
  });

  it("interroge le domaine du pays et convertit les offres (sans les offres anonymes)", async () => {
    const fetchMock = vi.fn().mockResolvedValue(
      new Response(
        JSON.stringify({
          totalCount: 2,
          jobs: [
            { id: 42, title: "<b>Assistant</b> administratif", company: " Atelier Norme ", location: "Liège", snippet: "Gestion&nbsp;des devis &amp; factures", type: "CDI", link: "https://be.jooble.org/desc/42", updated: "2026-11-29T08:00:00" },
            { id: 43, title: "Anonyme", company: "" },
          ],
        }),
        { status: 200 },
      ),
    );
    vi.stubGlobal("fetch", fetchMock);
    const offers = await searchJooble("cle-be-123456", "be", "assistant administratif", 2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://be.jooble.org/api/cle-be-123456");
    expect(JSON.parse(init.body)).toMatchObject({ keywords: "assistant administratif", ResultOnPage: "50" });
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ source: "jooble", externalId: "42", title: "Assistant administratif", companyName: "Atelier Norme", country: "be", contract: "CDI", description: "Gestion des devis & factures" });
  });

  it("explique une clé refusée", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403 })));
    await expect(searchJooble("mauvaise-cle-000", "fr", "comptable", 2)).rejects.toThrow(/clé refusée.*fr\.jooble\.org/);
  });
});
