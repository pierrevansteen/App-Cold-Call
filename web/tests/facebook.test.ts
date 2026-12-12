import { describe, expect, it, vi } from "vitest";
import { isGenericEmail, normalizePostUrl, parseCommentItems, parseSearchItems, pickLinkedin, pickWebsite, searchQueries } from "../src/lib/prospects/facebook/parse";
import { draftLeadMessage, draftSystem, triageComments, type DraftInput } from "../src/lib/prospects/facebook/ai";
import { DEFAULT_AI_SETTINGS } from "../src/lib/types";

const fakeClient = (...responses: object[]) => {
  const create = vi.fn();
  for (const r of responses) create.mockResolvedValueOnce(r);
  return { client: { beta: { messages: { create } } } as never, create };
};
const reply = (json: object, stop = "end_turn") => ({ stop_reason: stop, content: [{ type: "text", text: JSON.stringify(json) }] });

describe("Prospects - Facebook : adresse du post", () => {
  it("accepte les liens de partage et retire les paramètres de suivi", () => {
    expect(normalizePostUrl("https://www.facebook.com/share/r/1CSVWTMutU/?mibextid=wwXIfr")).toBe("https://www.facebook.com/share/r/1CSVWTMutU/");
    expect(normalizePostUrl("https://m.facebook.com/permalink.php?story_fbid=123&id=456&__cft__=x")).toBe("https://www.facebook.com/permalink.php?story_fbid=123&id=456");
  });
  it("refuse ce qui n'est pas un post Facebook", () => {
    expect(normalizePostUrl("https://evil.com/facebook.com/post")).toBeNull();
    expect(normalizePostUrl("https://www.facebook.com/")).toBeNull();
    expect(normalizePostUrl("javascript:alert(1)")).toBeNull();
    expect(normalizePostUrl("pas une url")).toBeNull();
  });
});

describe("Prospects - Facebook : commentaires Apify", () => {
  it("regroupe les commentaires d'un même auteur et lit le sujet du post", () => {
    const { comments, postTitle } = parseCommentItems([
      { profileName: "Immo Delta", profileUrl: "https://facebook.com/immodelta", text: "Très utile pour nos agents", postTitle: "L'IA dans l'immobilier" },
      { profileName: "immo delta", text: "On cherche justement une solution" },
      { profileName: "Julie M.", text: "Top" },
      { text: "sans auteur" },
      null,
    ]);
    expect(postTitle).toBe("L'IA dans l'immobilier");
    expect(comments).toHaveLength(2);
    expect(comments[0].text).toBe("Très utile pour nos agents\nOn cherche justement une solution");
  });
});

describe("Prospects - Facebook : site, LinkedIn et adresse e-mail", () => {
  const results = [
    { url: "https://www.facebook.com/immodelta", title: "Immo Delta | Facebook" },
    { url: "https://www.pagesdor.be/immo-delta", title: "Immo Delta - Pages d'Or" },
    { url: "https://www.autre-agence.be/", title: "Autre agence à Liège" },
    { url: "https://www.immodelta.be/fr/biens", title: "Biens à vendre" },
    { url: "https://be.linkedin.com/company/immo-delta?trk=x", title: "Immo Delta | LinkedIn" },
  ];
  it("prend le premier site officiel qui correspond au nom", () => {
    expect(pickWebsite(results, "Immo Delta")).toBe("https://www.immodelta.be");
  });
  it("aucun site plutôt qu'un mauvais site", () => {
    expect(pickWebsite([{ url: "https://www.autre-agence.be/", title: "Agence à Liège" }], "Immo Delta")).toBeNull();
  });
  it("trouve la page LinkedIn de l'entreprise", () => {
    expect(pickLinkedin(results, "Immo Delta")).toBe("https://www.linkedin.com/company/immo-delta/");
    expect(pickLinkedin([{ url: "https://www.linkedin.com/in/jean-dupont", title: "Jean Dupont" }], "Immo Delta")).toBeNull();
  });
  it("ne garde que les adresses génériques", () => {
    expect(isGenericEmail("info@immodelta.be")).toBe(true);
    expect(isGenericEmail("contact.fr@immodelta.be")).toBe(true);
    expect(isGenericEmail("jean.dupont@immodelta.be")).toBe(false);
    expect(isGenericEmail(null)).toBe(false);
  });
  it("relie les résultats Google à leurs requêtes", () => {
    const q = searchQueries({ business_name: 'Immo "Delta"', city: "Liège", activity: null });
    expect(q.site).toBe('"Immo Delta" Liège');
    const map = parseSearchItems([{ searchQuery: { term: q.site }, organicResults: [{ url: "https://www.immodelta.be", title: "Immo Delta" }] }]);
    expect(map.get(q.site)?.[0].url).toBe("https://www.immodelta.be");
  });
});

describe("Prospects - Facebook : tri par l'IA", () => {
  const comments = Array.from({ length: 65 }, (_, i) => ({ author: `Auteur ${i}`, authorUrl: null, text: `commentaire ${i}` }));
  it("trie par lots, ignore les numéros hors lot et les doublons", async () => {
    const { client, create } = fakeClient(
      reply({ pros: [{ index: 3, business_name: "Immo Delta", activity: "agence immobilière", city: "" }, { index: 70, business_name: "Hors lot", activity: "", city: "" }, { index: 3, business_name: "Doublon", activity: "", city: "" }] }),
      reply({ pros: [{ index: 61, business_name: "Compta Plus", activity: "", city: "Namur" }, { index: 62, business_name: " ", activity: "", city: "" }] }),
    );
    const pros = await triageComments(comments, client);
    expect(create).toHaveBeenCalledTimes(2);
    expect(pros.map((p) => [p.index, p.business_name, p.activity, p.city])).toEqual([
      [3, "Doublon", null, null],
      [61, "Compta Plus", null, "Namur"],
    ]);
  });
  it("signale un refus de l'IA", async () => {
    const { client } = fakeClient(reply({}, "refusal"));
    await expect(triageComments(comments.slice(0, 5), client)).rejects.toThrow(/refusé/);
  });
});

describe("Prospects - Facebook : rédaction", () => {
  const input: DraftInput = {
    settings: { ...DEFAULT_AI_SETTINGS, offers: "Employés IA pour l'administratif" },
    sender: { name: "Pierre", company: "FLUGIA" },
    topic: "L'IA dans l'immobilier",
    link: "https://flugia.com/demo",
    lead: { business_name: "Immo Delta", activity: "agence immobilière", city: "Liège", comment: "On cherche une solution" },
  };
  it("interdit de citer Facebook ou le commentaire et impose la désinscription", () => {
    const s = draftSystem(input);
    expect(s).toMatch(/Ne mentionne jamais Facebook/);
    expect(s).toMatch(/répondez simplement « stop »/);
  });
  it("met en forme le message et borne la note LinkedIn", async () => {
    const { client } = fakeClient(reply({ subject: "Gagner du temps à l'agence", body: "Bonjour, je me permets de vous écrire.", linkedin_note: "x".repeat(400) }));
    const d = await draftLeadMessage(input, client);
    expect(d.body.startsWith("Bonjour,\n\nJe me permets")).toBe(true);
    expect(d.linkedin_note).toHaveLength(300);
  });
});
