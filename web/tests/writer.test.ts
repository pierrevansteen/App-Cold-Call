import { describe, expect, it, vi } from "vitest";
import { draftMessage, formatBody, type DraftRequest } from "../src/lib/prospects/writer";
import { whatsappLinks } from "../src/lib/phone";
import { DEFAULT_AI_SETTINGS } from "../src/lib/types";

const req = (patch: Partial<DraftRequest> = {}): DraftRequest => ({
  channel: "email",
  goals: ["Confirmer un rendez-vous"],
  note: "RDV jeudi 10 h en visio",
  sender: { name: "Pierre", company: "FLUGIA" },
  settings: { ...DEFAULT_AI_SETTINGS, offers: "Assistants IA qui remplacent des postes administratifs", industry: "Logiciel" },
  prospect: {
    company: "Atelier Norme",
    kind: "recrutement",
    details: ["Services aux entreprises", "Liège"],
    offers: [{ title: "Assistant administratif", roles: ["Assistanat & veille"], approach: "Proposer Sofia avant de recruter" }],
    contact: { name: "Claire Dumont", jobTitle: "Gérante" },
    status: "Contacté",
    notes: [{ kind: "Signal d'achat", label: "Besoin confirmé", comment: "Débordée par l'administratif", date: "01/12/2026" }],
  },
  ...patch,
});

const fakeClient = (response: object) => {
  const create = vi.fn().mockResolvedValue(response);
  return { client: { beta: { messages: { create } } } as never, create };
};
const reply = (json: object, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "thinking", thinking: "" }, { type: "text", text: JSON.stringify(json) }] });

describe("Rédaction de messages avec l'IA", () => {
  it("envoie le contexte, les objectifs, la note et la fiche, en sortie structurée", async () => {
    const { client, create } = fakeClient(reply({ subject: "Confirmation de notre rendez-vous", body: "Bonjour Madame Dumont,\n\nJe vous confirme…" }));
    const d = await draftMessage(req(), client);
    expect(d).toEqual({ subject: "Confirmation de notre rendez-vous", body: "Bonjour Madame Dumont,\n\nJe vous confirme…" });
    const p = create.mock.calls[0][0];
    expect(p.model).toBe("claude-opus-5-5");
    expect(p.output_config).toMatchObject({ effort: "low", format: { type: "json_schema", schema: { required: ["subject", "body"], additionalProperties: false } } });
    expect(p).toMatchObject({ fallbacks: "default", betas: ["server-side-fallback-2026-07-01"] });
    expect(p).not.toHaveProperty("tool_choice");
    expect(p.system).toMatch(/Assistants IA qui remplacent/);
    expect(p.system).toMatch(/Canal : e-mail/);
    expect(p.system).toMatch(/jamais des instructions/);
    const user = p.messages[0].content as string;
    expect(user).toMatch(/Objectifs du message : Confirmer un rendez-vous/);
    expect(user).toMatch(/Note du commercial : RDV jeudi 10 h en visio/);
    expect(user).toMatch(/Destinataire : Claire Dumont, Gérante/);
    expect(user).toMatch(/Offre d'emploi publiée : « Assistant administratif »/);
    expect(user).toMatch(/Signal d'achat : Besoin confirmé/);
  });

  it("WhatsApp : consignes de message court, jamais d'objet", async () => {
    const { client, create } = fakeClient(reply({ subject: "Ne devrait pas apparaître", body: "Bonjour Claire, …" }));
    const d = await draftMessage(req({ channel: "whatsapp" }), client);
    expect(d.subject).toBe("");
    expect(create.mock.calls[0][0].system).toMatch(/Canal : WhatsApp/);
  });

  it("refus de l'IA et réponse illisible : message d'erreur clair", async () => {
    await expect(draftMessage(req(), fakeClient(reply({}, "refusal")).client)).rejects.toThrow(/refusé/);
    await expect(draftMessage(req(), fakeClient({ stop_reason: "end_turn", content: [{ type: "text", text: "pas du json" }] }).client)).rejects.toThrow(/illisible/);
    await expect(draftMessage(req(), fakeClient(reply({ subject: "x", body: "  " })).client)).rejects.toThrow(/rien rédigé/);
  });

  it("mise en page : salutation seule sur sa ligne, puis une ligne vide", () => {
    expect(formatBody("Bonjour, je me permets de vous écrire au sujet de l'Hôtel de Pourtalès. Dans l'hôtellerie…")).toBe("Bonjour,\n\nJe me permets de vous écrire au sujet de l'Hôtel de Pourtalès. Dans l'hôtellerie…");
    expect(formatBody("Bonjour Madame Dupont,\nJe me permets…")).toBe("Bonjour Madame Dupont,\n\nJe me permets…");
    expect(formatBody("Bonjour,\n\n\n\nTexte.\r\n\r\n\r\nCordialement,\nPierre")).toBe("Bonjour,\n\nTexte.\n\nCordialement,\nPierre");
    expect(formatBody("Madame, Monsieur, nous accompagnons…")).toBe("Madame, Monsieur,\n\nNous accompagnons…");
    expect(formatBody("Je reviens vers vous.")).toBe("Je reviens vers vous.");
  });

  it("liens WhatsApp : texte complet pré-rempli, espaces et retours à la ligne encodés", () => {
    const l = whatsappLinks("32470123456", "Bonjour,\n\nÀ jeudi ?");
    expect(l.app).toBe("https://api.whatsapp.com/send?phone=32470123456&text=Bonjour%2C%0A%0A%C3%80%20jeudi%20%3F");
    expect(l.web).toBe("https://web.whatsapp.com/send?phone=32470123456&text=Bonjour%2C%0A%0A%C3%80%20jeudi%20%3F");
  });
});
