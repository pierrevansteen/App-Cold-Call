import { describe, expect, it } from "vitest";
import { parseWebhook } from "../src/lib/whatsapp/parse";

const wrap = (value: Record<string, unknown>) => ({ object: "whatsapp_business_account", entry: [{ id: "WABA", changes: [{ field: "messages", value: { messaging_product: "whatsapp", metadata: { phone_number_id: "PNID", display_phone_number: "32470000000" }, ...value } }] }] });

describe("webhook WhatsApp", () => {
  it("lit un message texte avec le nom du profil", () => {
    const { messages, statuses } = parseWebhook(
      wrap({
        contacts: [{ wa_id: "32470123456", profile: { name: "Léa" } }],
        messages: [{ from: "32470123456", id: "wamid.1", timestamp: "1765281600", type: "text", text: { body: "Bonjour, vous avez une table pour 4 samedi ?" } }],
      }),
    );
    expect(statuses).toHaveLength(0);
    expect(messages).toEqual([
      expect.objectContaining({ phoneNumberId: "PNID", from: "32470123456", profileName: "Léa", wamid: "wamid.1", kind: "text", body: "Bonjour, vous avez une table pour 4 samedi ?", at: new Date(1765281600 * 1000).toISOString() }),
    ]);
  });

  it("lit les médias, positions, boutons et réactions", () => {
    const { messages } = parseWebhook(
      wrap({
        messages: [
          { from: "33612345678", id: "w2", timestamp: "1", type: "image", image: { id: "MEDIA1", mime_type: "image/jpeg", caption: "Notre carte" } },
          { from: "33612345678", id: "w3", timestamp: "2", type: "document", document: { id: "MEDIA2", filename: "devis.pdf", mime_type: "application/pdf" } },
          { from: "33612345678", id: "w4", timestamp: "3", type: "location", location: { latitude: 50.46, longitude: 4.86, name: "Namur" } },
          { from: "33612345678", id: "w5", timestamp: "4", type: "interactive", interactive: { type: "button_reply", button_reply: { id: "b1", title: "Oui, appelez-moi" } } },
          { from: "33612345678", id: "w6", timestamp: "5", type: "button", button: { text: "Plus tard", payload: "later" } },
          { from: "33612345678", id: "w7", timestamp: "6", type: "reaction", reaction: { message_id: "wamid.out", emoji: "👍" } },
          { from: "33612345678", id: "w8", timestamp: "7", type: "voice", voice: { id: "MEDIA3", mime_type: "audio/ogg" } },
          { from: "33612345678", id: "w9", timestamp: "8", type: "order" },
        ],
      }),
    );
    expect(messages.map((m) => [m.kind, m.body, m.mediaId])).toEqual([
      ["image", "Notre carte", "MEDIA1"],
      ["document", "devis.pdf", "MEDIA2"],
      ["location", "Namur · 50.46,4.86", null],
      ["interactive", "Oui, appelez-moi", null],
      ["button", "Plus tard", null],
      ["reaction", "👍", null],
      ["audio", null, "MEDIA3"],
      ["unsupported", null, null],
    ]);
    expect(messages[5].contextId).toBe("wamid.out");
    expect(messages[1].mediaName).toBe("devis.pdf");
  });

  it("lit les statuts d'envoi et l'erreur d'un échec", () => {
    const { statuses } = parseWebhook(
      wrap({
        statuses: [
          { id: "wamid.out", status: "delivered", timestamp: "10", recipient_id: "32470123456" },
          { id: "wamid.out2", status: "failed", timestamp: "11", recipient_id: "32470123456", errors: [{ code: 131047, title: "Re-engagement message", error_data: { details: "Message failed to send because more than 24 hours have passed" } }] },
          { id: "wamid.x", status: "deleted", timestamp: "12" },
        ],
      }),
    );
    expect(statuses).toHaveLength(2);
    expect(statuses[0]).toMatchObject({ wamid: "wamid.out", status: "delivered", error: null });
    expect(statuses[1].error).toContain("131047");
    expect(statuses[1].error).toContain("24 hours");
  });

  it("ignore un corps inattendu sans planter", () => {
    expect(parseWebhook(null)).toEqual({ messages: [], statuses: [] });
    expect(parseWebhook({ entry: [{ changes: [{ value: { messages: [{ id: "x" }] } }] }] })).toEqual({ messages: [], statuses: [] });
  });
});
