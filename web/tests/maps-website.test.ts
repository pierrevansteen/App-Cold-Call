import { describe, expect, it, vi } from "vitest";
vi.mock("server-only", () => ({}));
import { safeExtract } from "../src/lib/prospects/maps/website";

describe("lecture d'une page web", () => {
  it("ne plante pas sur un lien mailto: / tel: mal encodé", () => {
    const html = `<a href="mailto:contact%E9@flunch.fr">x</a><a href="tel:%2B33%">t</a> <p>01 45 22 39 52</p> <a href="mailto:info@flunch.fr">i</a>`;
    expect(() => safeExtract(html, "www.flunch.fr")).not.toThrow();
    expect(safeExtract(html, "www.flunch.fr").email).toContain("@flunch.fr");
  });
});
