import { afterEach, describe, expect, it, vi } from "vitest";
import { categoryFromOsmTags, MAPS_CATEGORIES } from "../src/lib/prospects/maps/categories";
import { isMapsCountry, zoneCodes, zoneLabel } from "../src/lib/prospects/maps/zones";
import { normalizePhone, osmFields } from "../src/lib/prospects/maps/osm";
import { findContactOnWebsite, isPublicWebUrl } from "../src/lib/prospects/maps/website";

describe("Maps : catégories et zones", () => {
  it("retrouve la catégorie d'un établissement OpenStreetMap", () => {
    expect(categoryFromOsmTags({ amenity: "pub", name: "Le Pot" }, ["restaurant", "bar"])).toBe("bar");
    expect(categoryFromOsmTags({ shop: "hairdresser" }, ["restaurant", "bar"])).toBeNull();
    expect(Object.keys(MAPS_CATEGORIES).length).toBeGreaterThanOrEqual(50);
  });

  it("n'accepte que des zones connues (liste blanche des requêtes Overpass)", () => {
    expect(zoneCodes("be").has("BE-WLG")).toBe(true);
    expect(zoneCodes("fr").has("FR-69")).toBe(true); // département, enfant d'une région
    expect(zoneCodes("be").has('BE-WLG"];out;')).toBe(false);
    expect(zoneLabel("BE-WLG")).toBe("Liège");
    expect(isMapsCountry("lu")).toBe(true);
    expect(isMapsCountry("de")).toBe(false);
  });

  it("extrait les champs utiles d'un élément OSM", () => {
    const f = osmFields({ type: "way", id: 5, center: { lat: 50.6, lon: 5.5 }, tags: { name: "Chez Léon", "contact:phone": "+32 4 123 45 67; +32 4 765 43 21", email: "info@leon.be", "addr:street": "Rue Neuve", "addr:housenumber": "3", "addr:city": "Liège", cuisine: "belgian" } });
    expect(f).toMatchObject({ osm_id: "way/5", name: "Chez Léon", phone: "+32 4 123 45 67", email: "info@leon.be", address: "Rue Neuve 3", city: "Liège", lat: 50.6, details: { cuisine: "belgian" } });
    expect(normalizePhone("12")).toBeNull();
  });
});

describe("Maps : lecture des sites web", () => {
  afterEach(() => vi.unstubAllGlobals());

  it("refuse les adresses internes ou privées", () => {
    expect(isPublicWebUrl("https://www.restaurant-liege.be")).toBe(true);
    for (const u of ["http://localhost:3000", "http://127.0.0.1", "http://169.254.169.254/latest", "http://[::1]/", "http://intranet/", "ftp://site.be", "https://site.be:8443", "http://user:pw@site.be", "http://db.internal/"])
      expect(isPublicWebUrl(u), u).toBe(false);
  });

  it("trouve téléphone et e-mail, en privilégiant l'adresse du domaine", async () => {
    const html = `<html><a href="tel:+3241234567">Appeler</a> <a href="mailto:noreply@wix.com">x</a> <a href="mailto:contact@leon.be">Écrire</a></html>`;
    vi.stubGlobal("fetch", vi.fn().mockResolvedValue(new Response(html, { status: 200, headers: { "content-type": "text/html; charset=utf-8" } })));
    expect(await findContactOnWebsite("www.leon.be")).toEqual({ phone: "+3241234567", email: "contact@leon.be" });
  });

  it("ne suit pas une redirection vers une adresse interne", async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response(null, { status: 302, headers: { location: "http://169.254.169.254/latest/meta-data" } }));
    vi.stubGlobal("fetch", fetchMock);
    expect(await findContactOnWebsite("https://leon.be")).toEqual({ phone: null, email: null });
    expect(fetchMock.mock.calls.every(([u]) => !String(u).includes("169.254"))).toBe(true);
  });
});
