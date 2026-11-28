import type { Call } from "./types";

export const OUTCOME = {
  won: { label: "Gagné", cls: "bg-good-bg text-good" },
  lost: { label: "Perdu", cls: "bg-bad-bg text-bad" },
  uncertain: { label: "Incertain", cls: "bg-warn-bg text-warn" },
} as const;

export const VERDICT_LABEL: Record<string, string> = {
  clear: "Close net",
  close: "Sur le fil",
  uncertain: "Incertain",
  avoidable: "Perte évitable",
  not_ready: "Pas prêt",
};

export const STATUS_LABEL: Record<string, string> = {
  recording: "Enregistrement…",
  uploaded: "En file d'attente",
  transcribing: "Transcription…",
  analyzing: "Analyse en cours…",
  failed: "Échec",
};

const TZ = "Europe/Brussels";
export const fmtDate = (iso: string, opts: Intl.DateTimeFormatOptions = { weekday: "short", day: "numeric", month: "short" }) =>
  new Intl.DateTimeFormat("fr-BE", { timeZone: TZ, ...opts }).format(new Date(iso));
export const fmtHour = (iso: string) => new Intl.DateTimeFormat("fr-BE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
export const fmtDuration = (sec: number | null) => (sec ? `${Math.max(1, Math.round(sec / 60))} min` : "—");
export const pct = (x: number) => `${Math.round(x * 100)} %`;

export function relativeDay(iso: string) {
  const d = new Date(iso);
  const today = new Date();
  const diff = Math.floor((new Date(today.toDateString()).getTime() - new Date(d.toDateString()).getTime()) / 86400000);
  if (diff === 0) return `Aujourd'hui · ${fmtHour(iso)}`;
  if (diff === 1) return `Hier · ${fmtHour(iso)}`;
  return fmtDate(iso);
}

export const callName = (c: Call) => c.prospect_name ?? c.title;
