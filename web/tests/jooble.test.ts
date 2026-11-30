import { afterEach, describe, expect, it, vi } from "vitest";
import { bumpJoobleUsage, isJoobleCountry, joobleUsedToday, parseJoobleKeys, resolveJoobleTarget, searchJooble } from "../src/lib/prospects/sources";

const today = new Date().toISOString().slice(0, 10);

describe("Jooble", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("lit les clés par pays et ignore le reste", () => {
    expect(parseJoobleKeys(null)).toEqual({});
    expect(parseJoobleKeys("pas du json")).toEqual({});
    expect(parseJoobleKeys(JSON.stringify({ fr: "cle-fr-123456", be: "cle-be-123456", de: "x", lu: "y" }))).toEqual({ fr: "cle-fr-123456", be: "cle-be-123456" });
    expect(isJoobleCountry("ch")).toBe(true);
    expect(isJoobleCountry("lu")).toBe(false);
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
    const offers = await searchJooble({ keyCountry: "be", apiKey: "cle-be-123456" }, "be", "assistant administratif", 2);
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe("https://be.jooble.org/api/cle-be-123456");
    expect(JSON.parse(init.body)).toMatchObject({ keywords: "assistant administratif", ResultOnPage: "50" });
    expect(offers).toHaveLength(1);
    expect(offers[0]).toMatchObject({ source: "jooble", externalId: "42", title: "Assistant administratif", companyName: "Atelier Norme", country: "be", contract: "CDI", description: "Gestion des devis & factures" });
  });

  it("explique une clé refusée", async () => {
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response("", { status: 403 })));
    await expect(searchJooble({ keyCountry: "fr", apiKey: "mauvaise-cle-000" }, "fr", "comptable", 2)).rejects.toThrow(/clé refusée.*fr\.jooble\.org/);
  });

  it("le Luxembourg passe par la clé France avec la localisation « Luxembourg »", async () => {
    const keys = { fr: "cle-fr-123456" };
    expect(resolveJoobleTarget("lu", keys)).toEqual({ keyCountry: "fr", apiKey: "cle-fr-123456", location: "Luxembourg" });
    expect(resolveJoobleTarget("lu", { be: "cle-be-123456" })).toBeNull();
    expect(resolveJoobleTarget("be", keys)).toBeNull();
    const fetchMock = vi.fn().mockResolvedValue(new Response(JSON.stringify({ totalCount: 1, jobs: [{ id: 7, title: "Comptable", company: "Banque X" }] }), { status: 200 }));
    vi.stubGlobal("fetch", fetchMock);
    const offers = await searchJooble(resolveJoobleTarget("lu", keys)!, "lu", "comptable", 2);
    expect(fetchMock.mock.calls[0][0]).toBe("https://fr.jooble.org/api/cle-fr-123456");
    expect(JSON.parse(fetchMock.mock.calls[0][1].body)).toMatchObject({ location: "Luxembourg" });
    expect(offers[0].country).toBe("lu");
  });
});
