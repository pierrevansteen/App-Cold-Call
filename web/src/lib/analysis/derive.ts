import type { AnalysisResult, Segment } from "./schema";

/** Part de parole du commercial (0..1), calculée sur la durée des segments. */
export function talkRatio(segments: Segment[]): number {
  let rep = 0,
    total = 0;
  for (const s of segments) {
    const d = Math.max(0, s.end - s.start);
    total += d;
    if (s.speaker === "rep") rep += d;
  }
  return total ? Math.round((rep / total) * 100) / 100 : 0;
}

export function duration(segments: Segment[]): number {
  return segments.length ? Math.round(Math.max(...segments.map((s) => s.end))) : 0;
}

/** Transcription compacte horodatée, envoyée à l'IA. */
export function formatTranscript(segments: Segment[]): string {
  return segments
    .map((s) => `[${fmtTime(s.start)}] ${s.speaker === "rep" ? "COMMERCIAL" : "PROSPECT"}: ${s.text}`)
    .join("\n");
}

export function fmtTime(sec: number): string {
  const s = Math.max(0, Math.round(sec));
  const h = Math.floor(s / 3600),
    m = Math.floor((s % 3600) / 60),
    r = s % 60;
  const mm = String(m).padStart(2, "0"),
    rr = String(r).padStart(2, "0");
  return h ? `${h}:${mm}:${rr}` : `${mm}:${rr}`;
}

export function scores(a: AnalysisResult) {
  const obj = a.moments.filter((m) => m.kind === "objection");
  const sig = a.moments.filter((m) => m.kind === "signal");
  return {
    objections: { handled: obj.filter((m) => m.handled).length, total: obj.length },
    signals: { handled: sig.filter((m) => m.handled).length, total: sig.length },
    toRework: a.coaching.length,
  };
}

/** Garde les horodatages dans la durée réelle de l'appel. */
export function clampAnalysis(a: AnalysisResult, dur: number): AnalysisResult {
  const c = (n: number) => Math.min(Math.max(0, Math.round(n)), Math.max(0, dur));
  return {
    ...a,
    chapters: a.chapters.map((ch) => ({ ...ch, start: c(ch.start) })).sort((x, y) => x.start - y.start),
    moments: a.moments.map((m) => ({ ...m, at_sec: c(m.at_sec) })).sort((x, y) => x.at_sec - y.at_sec),
    coaching: a.coaching.map((k) => ({ ...k, at_sec: c(k.at_sec) })),
  };
}
