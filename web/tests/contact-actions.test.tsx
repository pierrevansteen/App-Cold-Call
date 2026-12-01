import { describe, expect, it } from "vitest";
import { renderToStaticMarkup } from "react-dom/server";
import { ContactActions } from "../src/components/ContactActions";

const html = (p: Parameters<typeof ContactActions>[0]) => renderToStaticMarkup(<ContactActions {...p} />);

describe("Boutons de contact", () => {
  it("mobile + WhatsApp connecté : Appeler et Message vers le numéro international", () => {
    const h = html({ phone: "0470 12 34 56", email: "a@b.be", country: "be", whatsapp: "+32498000000" });
    expect(h).toContain('href="https://api.whatsapp.com/send?phone=32470123456"');
    expect(h).toContain('href="https://api.whatsapp.com/send?phone=32470123456&amp;text=Bonjour%2C%0A%0A"');
    expect(h).toMatch(/Appeler/);
    expect(h).toMatch(/Message/);
    expect(h).not.toContain("mailto:");
  });

  it("mobile sans WhatsApp connecté : invite à connecter son numéro", () => {
    const h = html({ phone: "06 12 34 56 78", email: null, country: "fr", whatsapp: null });
    expect(h).toContain('href="/reglages/integrations"');
    expect(h).toMatch(/Connecter WhatsApp/);
    expect(h).not.toContain("whatsapp.com");
  });

  it("fixe avec e-mail : bouton e-mail plein", () => {
    const h = html({ phone: "01 42 22 11 00", email: "contact@bistrot.fr", country: "fr", whatsapp: "+32498000000" });
    expect(h).toContain('href="mailto:contact@bistrot.fr"');
    expect(h).toContain("bg-cta");
    expect(h).not.toContain("whatsapp.com");
  });

  it("fixe sans e-mail : bouton grisé, non cliquable", () => {
    const h = html({ phone: "04 223 45 67", email: null, country: "be", whatsapp: "+32498000000" });
    expect(h).toMatch(/Pas d.*e-mail/);
    expect(h).toContain('aria-disabled="true"');
    expect(h).not.toContain("href=");
  });
});
