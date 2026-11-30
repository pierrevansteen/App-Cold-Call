import { describe, expect, it } from "vitest";
import { clampAnalysis, fmtTime, scores, talkRatio } from "../src/lib/analysis/derive";
import { toSegments } from "../src/lib/analysis/transcribe";
import { AnalysisResult } from "../src/lib/analysis/schema";
import { computeAnalytics } from "../src/lib/analytics";
import { EXAMPLE_CALLS } from "../src/lib/demo/examples";
import { noteBody } from "../src/lib/integrations/hubspot";
import { noteText, normalizeUrl } from "../src/lib/integrations/odoo";

describe("dérivations", () => {
  it("calcule le temps de parole", () => {
    expect(talkRatio([
      { speaker: "rep", start: 0, end: 30, text: "a" },
      { speaker: "prospect", start: 30, end: 100, text: "b" },
    ])).toBe(0.3);
  });
  it("formate les temps", () => {
    expect(fmtTime(65)).toBe("01:05");
    expect(fmtTime(3725)).toBe("1:02:05");
  });
  it("borne les horodatages à la durée de l'appel", () => {
    const a = EXAMPLE_CALLS[0].analysis!;
    const c = clampAnalysis({ ...a, moments: [{ ...a.moments[0], at_sec: 99999 }] }, 600);
    expect(c.moments[0].at_sec).toBe(600);
  });
});

describe("transcription Deepgram", () => {
  it("attribue le canal micro au commercial en stéréo", () => {
    const segs = toSegments({
      results: {
        channels: [{}, {}],
        utterances: [
          { start: 0, end: 2, transcript: "Bonjour", channel: 0 },
          { start: 2, end: 4, transcript: "Salut", channel: 1 },
          { start: 4, end: 5, transcript: " ", channel: 1 },
        ],
      },
    });
    expect(segs.map((s) => s.speaker)).toEqual(["rep", "prospect"]);
  });
  it("utilise le premier locuteur en mono", () => {
    const segs = toSegments({ results: { utterances: [
      { start: 0, end: 1, transcript: "A", speaker: 1 },
      { start: 1, end: 2, transcript: "B", speaker: 0 },
    ] } });
    expect(segs.map((s) => s.speaker)).toEqual(["rep", "prospect"]);
  });
});

describe("exemples et analytics", () => {
  it("les analyses d'exemple respectent le schéma", () => {
    for (const c of EXAMPLE_CALLS) expect(() => AnalysisResult.parse(c.analysis)).not.toThrow();
  });
  it("calcule les scores d'un appel", () => {
    const s = scores(EXAMPLE_CALLS[0].analysis!);
    expect(s.objections).toEqual({ handled: 2, total: 2 });
  });
  it("agrège les analytics", () => {
    const a = computeAnalytics(EXAMPLE_CALLS);
    expect(a.total).toBe(3);
    expect(a.won).toBe(2);
    expect(a.winRate).toBeNull(); // < 5 appels
    expect(a.objections[0].count).toBe(2);
    expect(a.lostReasons[0]).toEqual({ reason: "Timing", count: 1 });
    expect(a.missedSignals[0].category).toBe("Urgence exprimée");
    expect(a.winningAnswers.length).toBeGreaterThan(0);
    expect(computeAnalytics(EXAMPLE_CALLS, false).total).toBe(0);
  });
  it("génère la note HubSpot", () => {
    expect(noteBody(EXAMPLE_CALLS[0].analysis!, "https://x/appels/1")).toContain("Voir l'analyse dans FLUGIA");
  });
});

describe("Odoo", () => {
  it("normalise l'adresse de l'instance", () => {
    expect(normalizeUrl("flugia.odoo.com/odoo/crm")).toBe("https://flugia.odoo.com");
    expect(normalizeUrl("https://erp.exemple.be/")).toBe("https://erp.exemple.be");
  });
  it("génère une note en texte brut", () => {
    const t = noteText(EXAMPLE_CALLS[0].analysis!, "https://x/appels/1");
    expect(t).toContain("Prochaines étapes :");
    expect(t).not.toContain("<");
  });
});

describe("Agenda", () => {
  it("détecte la plateforme et le lien de réunion", async () => {
    const { detectPlatform } = await import("../src/lib/calendar");
    expect(detectPlatform(null, "https://meet.google.com/abc-defg-hij")).toEqual({ platform: "meet", link: "https://meet.google.com/abc-defg-hij" });
    expect(detectPlatform("Rejoindre : https://teams.microsoft.com/l/meetup-join/19%3a123 merci").platform).toBe("teams");
    expect(detectPlatform("https://us02web.zoom.us/j/123456789?pwd=x").platform).toBe("zoom");
    expect(detectPlatform("Bureau, salle 2").platform).toBeNull();
  });
});
