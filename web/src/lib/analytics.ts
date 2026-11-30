import type { Call } from "./types";
import type { CoachingAxis, Moment } from "./analysis/schema";

export const MIN_FOR_WINRATE = 5;
export const MIN_FOR_TRENDS = 10;
export const MIN_EACH_FOR_COMPARE = 5;

export interface Analytics {
  total: number;
  won: number;
  lost: number;
  uncertain: number;
  winRate: number | null;
  byVerdict: Record<string, number>;
  lostCalls: { id: string; name: string; reason: string | null; date: string }[];
  lostReasons: { reason: string; count: number }[];
  objections: { category: string; count: number; handled: number }[];
  signals: { category: string; count: number; seized: number }[];
  worstObjection: { category: string; axis: CoachingAxis | null; callName: string; at: number; callId: string } | null;
  worstSignal: { category: string; axis: CoachingAxis | null; callName: string; at: number; callId: string } | null;
  winningAnswers: { prospect: string; rep: string; callName: string; callId: string; date: string }[];
  missedSignals: { category: string; quote: string; suggestion: string | null; callName: string; callId: string; date: string }[];
  compare: null | { won: Profile; lost: Profile };
  weekly: { week: string; won: number; lost: number; uncertain: number }[];
}

interface Profile {
  avgTalkRatio: number;
  avgObjectionsHandled: number;
  avgSignalsSeized: number;
  avgDurationMin: number;
}

const name = (c: Call) => c.prospect_name ?? c.title;

function group<T>(items: T[], key: (t: T) => string) {
  const m = new Map<string, T[]>();
  for (const it of items) m.set(key(it), [...(m.get(key(it)) ?? []), it]);
  return m;
}

function weekKey(iso: string) {
  const d = new Date(iso);
  const day = (d.getDay() + 6) % 7;
  d.setDate(d.getDate() - day);
  return d.toISOString().slice(0, 10);
}

export function computeAnalytics(calls: Call[], includeExamples = true): Analytics {
  const cs = calls.filter((c) => c.analysis && (includeExamples || !c.is_example));
  const won = cs.filter((c) => c.outcome === "won");
  const lost = cs.filter((c) => c.outcome === "lost");
  const all: (Moment & { call: Call })[] = cs.flatMap((c) => c.analysis!.moments.map((m) => ({ ...m, call: c })));

  const objections = [...group(all.filter((m) => m.kind === "objection"), (m) => m.category)]
    .map(([category, ms]) => ({ category, count: ms.length, handled: ms.filter((m) => m.handled).length }))
    .sort((a, b) => b.count - a.count);
  const signals = [...group(all.filter((m) => m.kind === "signal"), (m) => m.category)]
    .map(([category, ms]) => ({ category, count: ms.length, seized: ms.filter((m) => m.handled).length }))
    .sort((a, b) => b.count - a.count);

  const worst = (kind: "objection" | "signal") => {
    const missed = all.filter((m) => m.kind === kind && !m.handled);
    if (!missed.length) return null;
    const counts = [...group(missed, (m) => m.category)].sort((a, b) => b[1].length - a[1].length);
    const [category, ms] = counts[0];
    const m = ms[ms.length - 1];
    const axis = m.call.analysis!.coaching.find((k) => k.category === category) ?? null;
    return { category, axis, callName: name(m.call), at: m.at_sec, callId: m.call.id };
  };

  const winningAnswers = won
    .flatMap((c) =>
      c.analysis!.moments
        .filter((m) => m.kind === "objection" && m.handled && m.prospect_quote && m.rep_quote)
        .map((m) => ({ prospect: m.prospect_quote!, rep: m.rep_quote!, callName: name(c), callId: c.id, date: c.started_at })),
    )
    .slice(0, 6);

  const missedSignals = lost.flatMap((c) =>
    c.analysis!.moments
      .filter((m) => m.kind === "signal" && !m.handled)
      .map((m) => ({
        category: m.category,
        quote: m.prospect_quote ?? "",
        suggestion: c.analysis!.coaching.find((k) => k.category === m.category)?.try_phrase ?? null,
        callName: name(c),
        callId: c.id,
        date: c.started_at,
      })),
  );

  const profile = (xs: Call[]): Profile => {
    const avg = (f: (c: Call) => number) => (xs.length ? xs.reduce((s, c) => s + f(c), 0) / xs.length : 0);
    const ratio = (c: Call, kind: string) => {
      const ms = c.analysis!.moments.filter((m) => m.kind === kind);
      return ms.length ? ms.filter((m) => m.handled).length / ms.length : 1;
    };
    return {
      avgTalkRatio: avg((c) => c.talk_ratio_rep ?? 0),
      avgObjectionsHandled: avg((c) => ratio(c, "objection")),
      avgSignalsSeized: avg((c) => ratio(c, "signal")),
      avgDurationMin: avg((c) => (c.duration_sec ?? 0) / 60),
    };
  };

  const byVerdict: Record<string, number> = {};
  for (const c of cs) if (c.verdict) byVerdict[c.verdict] = (byVerdict[c.verdict] ?? 0) + 1;

  const weekly = [...group(cs, (c) => weekKey(c.started_at))]
    .map(([week, xs]) => ({
      week,
      won: xs.filter((c) => c.outcome === "won").length,
      lost: xs.filter((c) => c.outcome === "lost").length,
      uncertain: xs.filter((c) => c.outcome === "uncertain").length,
    }))
    .sort((a, b) => a.week.localeCompare(b.week));

  const decided = won.length + lost.length;
  return {
    total: cs.length,
    won: won.length,
    lost: lost.length,
    uncertain: cs.length - won.length - lost.length,
    winRate: cs.length >= MIN_FOR_WINRATE && decided ? won.length / decided : null,
    byVerdict,
    lostCalls: lost.map((c) => ({ id: c.id, name: name(c), reason: c.analysis!.lost_reason, date: c.started_at })),
    lostReasons: [...group(lost, (c) => c.analysis!.lost_reason ?? "Autre")]
      .map(([reason, xs]) => ({ reason, count: xs.length }))
      .sort((a, b) => b.count - a.count),
    objections,
    signals,
    worstObjection: worst("objection"),
    worstSignal: worst("signal"),
    winningAnswers,
    missedSignals,
    compare: won.length >= MIN_EACH_FOR_COMPARE && lost.length >= MIN_EACH_FOR_COMPARE ? { won: profile(won), lost: profile(lost) } : null,
    weekly,
  };
}

export interface General {
  total: number;
  avgDurationMin: number;
  avgTalkRatio: number;
  weekly: { week: string; count: number }[];
  byType: { type: string; count: number }[];
  recent: { id: string; name: string; type: string | null; duration: number | null; date: string }[];
}

/** Indicateurs génériques, valables pour tous les types d'appel (support, interne…). */
export function computeGeneral(calls: Call[], includeExamples = true): General {
  const cs = calls.filter((c) => includeExamples || !c.is_example);
  const avg = (f: (c: Call) => number) => (cs.length ? cs.reduce((s, c) => s + f(c), 0) / cs.length : 0);
  return {
    total: cs.length,
    avgDurationMin: avg((c) => (c.duration_sec ?? 0) / 60),
    avgTalkRatio: avg((c) => c.talk_ratio_rep ?? 0),
    weekly: [...group(cs, (c) => weekKey(c.started_at))].map(([week, xs]) => ({ week, count: xs.length })).sort((a, b) => a.week.localeCompare(b.week)),
    byType: [...group(cs, (c) => c.call_type ?? "Vente")].map(([type, xs]) => ({ type, count: xs.length })).sort((a, b) => b.count - a.count),
    recent: [...cs]
      .sort((a, b) => b.started_at.localeCompare(a.started_at))
      .slice(0, 8)
      .map((c) => ({ id: c.id, name: name(c), type: c.call_type, duration: c.duration_sec, date: c.started_at })),
  };
}
