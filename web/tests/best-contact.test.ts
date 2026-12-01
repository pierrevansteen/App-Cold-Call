import { describe, expect, it } from "vitest";
import { bestContact } from "../src/lib/prospects/best-contact";

const c = (id: string, p: { email?: string; phone?: string; mobile?: string } = {}) => ({ id, full_name: id, email: p.email ?? null, phone: p.phone ?? null, mobile: p.mobile ?? null });

describe("Contact utilisé au niveau de l'entreprise", () => {
  it("préfère le contact joignable sur mobile, et récupère un e-mail connu", () => {
    const b = bestContact([c("a", { email: "a@x.be", phone: "02 511 22 33" }), c("b", { phone: "0470 12 34 56" })], "be");
    expect(b).toMatchObject({ id: "b", phone: "0470 12 34 56", email: "a@x.be" });
  });
  it("sinon celui qui a un e-mail, sinon le premier, et rien sans contact", () => {
    expect(bestContact([c("a", { phone: "01 42 22 11 00" }), c("b", { email: "b@x.fr" })], "fr")?.id).toBe("b");
    expect(bestContact([c("a"), c("b")], "fr")?.id).toBe("a");
    expect(bestContact([], "fr")).toBeNull();
  });
});
