"use client";

import { useCallback, useEffect, useMemo, useRef, useState, useTransition } from "react";
import { useRouter, useSearchParams } from "next/navigation";
import type { Call } from "@/lib/types";
import { VERDICT_SCALE, type Moment } from "@/lib/analysis/schema";
import { fmtTime, scores } from "@/lib/analysis/derive";
import { IconCheck, IconCopy, IconEdit, IconPause, IconPlay, IconSpark, IconTarget } from "@/components/icons";
import { correctOutcome, correctSummary, prepareFollowUp, toggleStep } from "@/app/actions";

const TABS = [
  { key: "resume", label: "Résumé" },
  { key: "suivi", label: "Suivi" },
  { key: "coaching", label: "Coaching" },
  { key: "transcription", label: "Transcription" },
] as const;
type Tab = (typeof TABS)[number]["key"];

/* ───────────── Lecteur (audio réel ou horloge simulée pour les exemples) ───────────── */
function usePlayer(src: string | null | undefined, total: number) {
  const audio = useRef<HTMLAudioElement | null>(null);
  const [t, setT] = useState(0);
  const [playing, setPlaying] = useState(false);
  const raf = useRef<number | null>(null);

  useEffect(() => {
    if (!src || src === "") return;
    const a = new Audio(src);
    audio.current = a;
    const on = () => setT(a.currentTime);
    a.addEventListener("timeupdate", on);
    a.addEventListener("ended", () => setPlaying(false));
    return () => {
      a.pause();
      a.removeEventListener("timeupdate", on);
    };
  }, [src]);

  useEffect(() => {
    if (audio.current || !playing) return;
    let last = performance.now();
    const tick = (now: number) => {
      setT((x) => {
        const n = x + (now - last) / 1000;
        if (n >= total) setPlaying(false);
        return Math.min(n, total);
      });
      last = now;
      raf.current = requestAnimationFrame(tick);
    };
    raf.current = requestAnimationFrame(tick);
    return () => {
      if (raf.current) cancelAnimationFrame(raf.current);
    };
  }, [playing, total]);

  const toggle = () => {
    if (audio.current) {
      if (playing) audio.current.pause();
      else audio.current.play().catch(() => {});
    }
    setPlaying(!playing);
  };
  const seek = useCallback((sec: number, play = true) => {
    if (audio.current) {
      audio.current.currentTime = sec;
      if (play) audio.current.play().catch(() => {});
    }
    setT(sec);
    if (play) setPlaying(true);
  }, []);
  return { t, playing, toggle, seek };
}

const momentColor = (m: Moment) =>
  m.kind === "coaching" ? "bg-cta" : m.handled ? "bg-good" : "bg-bad";
const momentLabel = (m: Moment) => (m.kind === "objection" ? "Objection" : m.kind === "signal" ? "Signal" : "Coaching");

function useCopy() {
  const [copied, setCopied] = useState<string | null>(null);
  return {
    copied,
    copy: (key: string, text: string) => {
      navigator.clipboard.writeText(text);
      setCopied(key);
      setTimeout(() => setCopied(null), 1500);
    },
  };
}

export function CallView({ call }: { call: Call }) {
  const a = call.analysis!;
  const segs = call.transcript ?? [];
  const total = call.duration_sec ?? Math.max(1, ...segs.map((s) => s.end));
  const player = usePlayer(call.audio_url, total);
  const params = useSearchParams();
  const router = useRouter();
  const tab = (params.get("onglet") as Tab) ?? "resume";
  const setTab = (k: Tab) => router.replace(`?onglet=${k}`, { scroll: false });
  const replay = (sec: number) => player.seek(Math.max(0, sec - 3));

  return (
    <>
      {/* Lecteur + timeline */}
      <div className="card sticky top-3 z-10 p-4 shadow-sm">
        <div className="flex items-center gap-4">
          <button onClick={player.toggle} className="bg-flugia grid h-11 w-11 shrink-0 place-items-center rounded-full text-white" aria-label={player.playing ? "Pause" : "Lecture"}>
            {player.playing ? <IconPause className="h-5 w-5" /> : <IconPlay className="h-4 w-4" />}
          </button>
          <Timeline segs={segs} moments={a.moments} total={total} t={player.t} onSeek={player.seek} />
          <div className="hidden shrink-0 whitespace-nowrap text-right font-mono text-sm tabular-nums sm:block">
            {fmtTime(player.t)}<span className="text-muted"> / {fmtTime(total)}</span>
          </div>
        </div>
        <div className="mt-3 flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-muted sm:pl-15">
          <Legend cls="bg-good" label="Bien traité / saisi" />
          <Legend cls="bg-bad" label="À retravailler" />
          <Legend cls="bg-cta" label="Coaching" />
          <span className="ml-auto">
            Parole : <b className="text-ink">vous {Math.round((call.talk_ratio_rep ?? 0) * 100)} %</b> · prospect {100 - Math.round((call.talk_ratio_rep ?? 0) * 100)} %
          </span>
          {!call.audio_url && <span className="italic">(lecture simulée : appel d&apos;exemple sans audio)</span>}
        </div>
      </div>

      {/* Onglets */}
      <div className="mt-6 flex gap-1 overflow-x-auto border-b border-line" role="tablist">
        {TABS.map((x) => (
          <button
            key={x.key}
            role="tab"
            aria-selected={tab === x.key}
            onClick={() => setTab(x.key)}
            className={`-mb-px border-b-2 px-4 py-2.5 text-sm font-semibold ${tab === x.key ? "border-cta text-cta" : "border-transparent text-muted hover:text-ink"}`}
          >
            {x.label}
          </button>
        ))}
      </div>

      <div className="mt-5">
        {tab === "resume" && <Summary call={call} />}
        {tab === "suivi" && <FollowUp call={call} />}
        {tab === "coaching" && <Coaching call={call} onReplay={replay} />}
        {tab === "transcription" && <Transcript call={call} t={player.t} onSeek={(s) => player.seek(s)} />}
      </div>
    </>
  );
}

function Legend({ cls, label }: { cls: string; label: string }) {
  return (
    <span className="flex items-center gap-1.5">
      <span className={`h-2 w-2 rounded-full ${cls}`} /> {label}
    </span>
  );
}

function Timeline({ segs, moments, total, t, onSeek }: { segs: Call["transcript"] & {}; moments: Moment[]; total: number; t: number; onSeek: (s: number) => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const pos = (s: number) => `${(s / total) * 100}%`;
  const click = (e: React.MouseEvent) => {
    const r = ref.current!.getBoundingClientRect();
    onSeek(((e.clientX - r.left) / r.width) * total);
  };
  return (
    <div className="relative flex-1 select-none pt-5" ref={ref}>
      {/* Marqueurs */}
      {moments.map((m, i) => (
        <button
          key={i}
          onClick={() => onSeek(Math.max(0, m.at_sec - 3))}
          title={`${momentLabel(m)} · ${m.category} · ${fmtTime(m.at_sec)}`}
          className={`absolute top-0 h-3.5 w-3.5 -translate-x-1/2 rounded-full border-2 border-white shadow ${momentColor(m)} hover:scale-125`}
          style={{ left: pos(m.at_sec) }}
        />
      ))}
      <div onClick={click} className="relative h-9 cursor-pointer">
        {(["rep", "prospect"] as const).map((sp, row) => (
          <div key={sp} className="absolute inset-x-0 h-3 rounded bg-softer" style={{ top: row * 18 }}>
            {segs
              .filter((s) => s.speaker === sp)
              .map((s, i) => (
                <span
                  key={i}
                  className={`absolute h-3 rounded-sm ${sp === "rep" ? "bg-cta" : "bg-cyan"}`}
                  style={{ left: pos(s.start), width: `max(2px, ${((s.end - s.start) / total) * 100}%)` }}
                />
              ))}
          </div>
        ))}
        <div className="absolute -top-1 bottom-[-4px] w-0.5 bg-ink" style={{ left: pos(t) }} />
      </div>
      <div className="mt-1 flex justify-between text-[10px] text-muted">
        <span>Vous</span>
        <span>Prospect</span>
      </div>
    </div>
  );
}

/* ───────────── Résumé ───────────── */
function Summary({ call }: { call: Call }) {
  const a = call.analysis!;
  const { copied, copy } = useCopy();
  const [editing, setEditing] = useState<number | null>(null);
  const [pending, start] = useTransition();
  const steps = call.next_steps ?? [];
  const canEdit = !call.is_example;

  const plain = `${a.title}\n\nL'essentiel\n${a.key_points.map((p) => `- ${p}`).join("\n")}\n\n${a.detailed_summary
    .map((s) => `${s.heading}\n${s.bullets.map((b) => `- ${b}`).join("\n")}`)
    .join("\n\n")}`;

  return (
    <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
      <div className="space-y-5">
        <section className="card p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">L&apos;essentiel</h3>
            <button onClick={() => copy("sum", plain)} className="btn btn-ghost py-1.5 text-xs">
              {copied === "sum" ? <IconCheck /> : <IconCopy />} {copied === "sum" ? "Copié" : "Copier le résumé"}
            </button>
          </div>
          <ul className="mt-4 space-y-2.5">
            {a.key_points.map((p, i) => (
              <li key={i} className="group flex gap-3 text-sm leading-relaxed">
                <span className="bg-flugia mt-2 h-1.5 w-1.5 shrink-0 rounded-full" />
                {editing === i ? (
                  <form
                    className="flex flex-1 gap-2"
                    action={(f) => start(async () => { await correctSummary(call.id, i, String(f.get("t"))); setEditing(null); })}
                  >
                    <input name="t" defaultValue={p} className="input py-1" autoFocus />
                    <button className="btn btn-primary py-1 text-xs" disabled={pending}>OK</button>
                  </form>
                ) : (
                  <span className="flex-1">
                    {p}
                    {canEdit && (
                      <button onClick={() => setEditing(i)} className="ml-2 text-muted opacity-0 group-hover:opacity-100" title="Corriger">
                        <IconEdit className="inline h-3.5 w-3.5" />
                      </button>
                    )}
                  </span>
                )}
              </li>
            ))}
          </ul>
          {canEdit && <p className="mt-4 text-xs text-muted">Rédigé par FLUGIA. Survolez une phrase pour la corriger.</p>}
        </section>

        <section className="card p-6">
          <h3 className="font-bold">Résumé détaillé</h3>
          <div className="mt-4 grid gap-5 sm:grid-cols-2">
            {a.detailed_summary.map((s) => (
              <div key={s.heading}>
                <div className="text-xs font-semibold uppercase tracking-wide text-cta">{s.heading}</div>
                <ul className="mt-2 space-y-1.5 text-sm text-ink-2">
                  {s.bullets.map((b, i) => <li key={i}>• {b}</li>)}
                </ul>
              </div>
            ))}
          </div>
        </section>
      </div>

      <section className="card h-fit p-6">
        <h3 className="font-bold">Prochaines étapes</h3>
        {(["rep", "prospect"] as const).map((side) => {
          const list = steps.filter((s) => s.side === side);
          return (
            <div key={side} className="mt-4">
              <div className="flex justify-between text-xs font-semibold text-muted">
                <span>{side === "rep" ? "De votre côté" : `Côté ${call.prospect_name?.split(" ")[0] ?? "prospect"}`}</span>
                <span>{list.filter((s) => s.done).length}/{list.length}</span>
              </div>
              <ul className="mt-2 space-y-2">
                {list.map((s) => (
                  <li key={s.id}>
                    <label className="flex cursor-pointer gap-3 text-sm">
                      <input
                        type="checkbox"
                        defaultChecked={s.done}
                        onChange={(e) => start(() => toggleStep(s.id, e.target.checked, call.id))}
                        className="mt-0.5 h-4 w-4 accent-[var(--color-cta)]"
                      />
                      <span className={s.done ? "text-muted line-through" : ""}>{s.text}</span>
                    </label>
                  </li>
                ))}
                {list.length === 0 && <li className="text-sm text-muted">Aucune étape.</li>}
              </ul>
            </div>
          );
        })}
      </section>
    </div>
  );
}

/* ───────────── Suivi ───────────── */
function FollowUp({ call }: { call: Call }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const { copied, copy } = useCopy();
  const kit = call.follow_up;
  const first = call.prospect_name?.split(" ")[0] ?? "le prospect";

  if (!kit)
    return (
      <section className="card p-8 text-center">
        <IconSpark className="mx-auto h-6 w-6 text-cta" />
        <h3 className="mt-3 text-lg font-bold">Préparer le suivi de {first}</h3>
        <p className="mx-auto mt-2 max-w-md text-sm text-muted">
          FLUGIA rédige un email, un message court et la liste de vos promesses à partir de l&apos;appel. Rien n&apos;est envoyé
          automatiquement : vous relisez, puis vous copiez ou ouvrez le brouillon dans votre messagerie.
        </p>
        <button
          disabled={pending}
          onClick={() => start(async () => { try { await prepareFollowUp(call.id); } catch (e) { setError((e as Error).message); } })}
          className="btn btn-primary mx-auto mt-5"
        >
          {pending ? "Rédaction…" : "Préparer le suivi"}
        </button>
        {error && <p className="mt-3 text-sm text-bad">{error}</p>}
      </section>
    );

  const mailto = `mailto:?subject=${encodeURIComponent(kit.email_subject)}&body=${encodeURIComponent(kit.email_body)}`;
  return (
    <div className="grid gap-5 lg:grid-cols-[1.6fr_1fr]">
      <section className="card p-6">
        <div className="flex items-center justify-between gap-2">
          <h3 className="font-bold">Email de suivi</h3>
          <div className="flex gap-2">
            <button onClick={() => copy("mail", `${kit.email_subject}\n\n${kit.email_body}`)} className="btn btn-ghost py-1.5 text-xs">
              {copied === "mail" ? <IconCheck /> : <IconCopy />} Copier
            </button>
            <a href={mailto} className="btn btn-primary py-1.5 text-xs">Ouvrir le brouillon</a>
          </div>
        </div>
        <div className="mt-4 rounded-xl bg-softer p-4">
          <div className="text-sm font-semibold">Objet : {kit.email_subject}</div>
          <pre className="mt-3 whitespace-pre-wrap font-sans text-sm leading-relaxed text-ink-2">{kit.email_body}</pre>
        </div>
      </section>
      <div className="space-y-5">
        <section className="card p-6">
          <div className="flex items-center justify-between">
            <h3 className="font-bold">Message court</h3>
            <button onClick={() => copy("sms", kit.short_message)} className="btn btn-ghost py-1.5 text-xs">
              {copied === "sms" ? <IconCheck /> : <IconCopy />} Copier
            </button>
          </div>
          <p className="mt-3 text-sm text-ink-2">{kit.short_message}</p>
        </section>
        <section className="card p-6">
          <h3 className="font-bold">Ce que vous avez promis</h3>
          <ul className="mt-3 space-y-1.5 text-sm text-ink-2">
            {kit.promises.map((p, i) => <li key={i}>• {p}</li>)}
          </ul>
        </section>
        <button disabled={pending} onClick={() => start(() => prepareFollowUp(call.id))} className="text-sm font-semibold text-cta hover:underline">
          {pending ? "Rédaction…" : "Régénérer le kit"}
        </button>
      </div>
    </div>
  );
}

/* ───────────── Coaching ───────────── */
function Coaching({ call, onReplay }: { call: Call; onReplay: (s: number) => void }) {
  const a = call.analysis!;
  const sc = scores(a);
  const { copied, copy } = useCopy();
  const [pending, start] = useTransition();
  const idx = VERDICT_SCALE.findIndex((v) => v.key === a.verdict);
  const plan = a.coaching.map((k, i) => `${i + 1}. ${k.title}\n   À essayer : « ${k.try_phrase} »`).join("\n");
  const verdictTitle = { won: "Gagné", lost: "Perdu", uncertain: "Incertain" }[call.outcome ?? a.outcome];

  return (
    <div className="space-y-5">
      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <section className="card p-6">
          <div className="flex items-start justify-between gap-3">
            <div>
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">Verdict</div>
              <h3 className="mt-1 text-xl font-bold">{verdictTitle} · {VERDICT_SCALE[idx]?.label}</h3>
            </div>
            {!call.is_example && (
              <select
                defaultValue={call.outcome ?? a.outcome}
                onChange={(e) => start(() => correctOutcome(call.id, e.target.value as "won"))}
                className="input w-auto py-1 text-xs"
                aria-label="Corriger l'issue"
                disabled={pending}
              >
                <option value="won">Gagné</option>
                <option value="lost">Perdu</option>
                <option value="uncertain">Incertain</option>
              </select>
            )}
          </div>
          <p className="mt-2 text-sm text-ink-2">{a.verdict_reason}</p>
          <div className="mt-5">
            <div className="grid grid-cols-5 gap-1.5">
              {VERDICT_SCALE.map((v, i) => (
                <div key={v.key} className="text-center">
                  <div className={`h-2 rounded-full ${i === idx ? "bg-flugia" : i < 2 ? "bg-bad-bg" : i === 2 ? "bg-soft" : "bg-good-bg"}`} />
                  <div className={`mt-1.5 text-[11px] ${i === idx ? "font-bold text-ink" : "text-muted"}`}>{v.label}</div>
                </div>
              ))}
            </div>
            <div className="mt-1 flex justify-between text-[10px] font-semibold uppercase tracking-wide text-muted">
              <span>Perdu</span><span>Gagné</span>
            </div>
          </div>
        </section>

        <section className="card relative overflow-hidden p-6">
          <div className="bg-flugia absolute inset-y-0 left-0 w-1" />
          <span className="chip bg-soft text-cta"><IconTarget className="h-3.5 w-3.5" /> Au prochain appel</span>
          <h3 className="mt-3 text-lg font-bold leading-snug">{a.priority.title}</h3>
          <p className="mt-2 text-sm text-muted">{a.priority.detail}</p>
        </section>
      </div>

      <section className="grid gap-4 sm:grid-cols-4">
        <Metric label="Temps de parole" value={`${Math.round((call.talk_ratio_rep ?? 0) * 100)} %`} hint="Idéal : 40 à 55 %" />
        <Metric label="Objections bien traitées" value={`${sc.objections.handled} / ${sc.objections.total}`} />
        <Metric label="Signaux d'achat saisis" value={`${sc.signals.handled} / ${sc.signals.total}`} />
        <Metric label="Points à travailler" value={String(sc.toRework)} />
      </section>

      <section>
        <div className="mb-3 flex items-center justify-between">
          <h3 className="font-bold">Axes de progrès</h3>
          <button onClick={() => copy("plan", plan)} className="btn btn-ghost py-1.5 text-xs">
            {copied === "plan" ? <IconCheck /> : <IconCopy />} Copier le plan
          </button>
        </div>
        <div className="space-y-4">
          {a.coaching.map((k, i) => (
            <article key={i} className="card p-6">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div className="flex gap-3">
                  <span className="bg-flugia grid h-7 w-7 shrink-0 place-items-center rounded-full text-sm font-bold text-white">{i + 1}</span>
                  <div>
                    <h4 className="font-bold">{k.title}</h4>
                    <div className="mt-0.5 text-xs text-muted">{k.category} · {k.diagnosis}</div>
                  </div>
                </div>
                <button onClick={() => onReplay(k.at_sec)} className="btn btn-ghost py-1.5 text-xs">
                  <IconPlay className="h-3 w-3" /> Réécouter {fmtTime(k.at_sec)}
                </button>
              </div>
              <div className="mt-4 grid gap-3 md:grid-cols-2">
                <Quote who={call.prospect_name?.split(" ")[0] ?? "Prospect"} text={k.prospect_quote} tone="cyan" />
                <Quote who="Vous" text={k.rep_quote} tone="cta" />
              </div>
              <div className="mt-3 flex items-start justify-between gap-3 rounded-xl border border-good/20 bg-good-bg p-4">
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wide text-good">À essayer</div>
                  <p className="mt-1 text-sm">« {k.try_phrase} »</p>
                </div>
                <button onClick={() => copy(`k${i}`, k.try_phrase)} className="text-good" title="Copier">
                  {copied === `k${i}` ? <IconCheck /> : <IconCopy />}
                </button>
              </div>
            </article>
          ))}
        </div>
      </section>
    </div>
  );
}

function Metric({ label, value, hint }: { label: string; value: string; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs text-muted">{label}</div>
      <div className="mt-1 text-xl font-bold">{value}</div>
      {hint && <div className="text-[11px] text-muted">{hint}</div>}
    </div>
  );
}

function Quote({ who, text, tone }: { who: string; text: string; tone: "cta" | "cyan" }) {
  return (
    <div className={`rounded-xl border-l-4 bg-softer p-4 ${tone === "cta" ? "border-cta" : "border-cyan"}`}>
      <div className="text-xs font-semibold text-muted">{who}</div>
      <p className="mt-1 text-sm italic text-ink-2">« {text} »</p>
    </div>
  );
}

/* ───────────── Transcription ───────────── */
function Transcript({ call, t, onSeek }: { call: Call; t: number; onSeek: (s: number) => void }) {
  const a = call.analysis!;
  const segs = useMemo(() => call.transcript ?? [], [call.transcript]);
  const [q, setQ] = useState("");
  const chapters = useMemo(
    () =>
      a.chapters.map((c, i) => ({
        ...c,
        end: a.chapters[i + 1]?.start ?? Infinity,
        segs: segs.filter((s) => s.start >= c.start && s.start < (a.chapters[i + 1]?.start ?? Infinity)),
      })),
    [a.chapters, segs],
  );
  const needle = q.trim().toLowerCase();
  const first = call.prospect_name?.split(" ")[0] ?? "Prospect";

  return (
    <div className="grid gap-5 lg:grid-cols-[220px_1fr]">
      <nav className="card h-fit p-3 lg:sticky lg:top-40">
        <div className="px-2 pb-2 text-xs font-semibold uppercase tracking-wide text-muted">Chapitres</div>
        {chapters.map((c, i) => (
          <button
            key={i}
            onClick={() => { onSeek(c.start); document.getElementById(`ch-${i}`)?.scrollIntoView({ behavior: "smooth", block: "start" }); }}
            className={`block w-full rounded-lg px-2 py-1.5 text-left text-sm ${t >= c.start && t < c.end ? "bg-soft font-semibold text-cta" : "hover:bg-softer"}`}
          >
            <span className="font-mono text-xs text-muted">{fmtTime(c.start)}</span> {c.title}
          </button>
        ))}
      </nav>
      <section className="card p-6">
        <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher dans la transcription…" className="input mb-5" />
        {chapters.map((c, i) => {
          const list = c.segs.filter((s) => !needle || s.text.toLowerCase().includes(needle));
          if (needle && !list.length) return null;
          return (
            <div key={i} id={`ch-${i}`} className="mb-6 scroll-mt-40">
              <div className="mb-3 flex items-baseline gap-2">
                <span className="text-xs font-semibold text-cta">Chapitre {i + 1}</span>
                <h4 className="font-bold">{c.title}</h4>
              </div>
              <div className="space-y-3">
                {list.map((s, j) => {
                  const active = t >= s.start && t < s.end;
                  return (
                    <div key={j} className={`flex gap-3 rounded-lg p-2 ${active ? "bg-soft" : ""}`}>
                      <button onClick={() => onSeek(s.start)} className="w-12 shrink-0 pt-0.5 text-left font-mono text-xs text-muted hover:text-cta">
                        {fmtTime(s.start)}
                      </button>
                      <div>
                        <div className={`text-xs font-semibold ${s.speaker === "rep" ? "text-cta" : "text-ink-2"}`}>{s.speaker === "rep" ? "Vous" : first}</div>
                        <p className="text-sm leading-relaxed">{s.text}</p>
                      </div>
                    </div>
                  );
                })}
              </div>
            </div>
          );
        })}
      </section>
    </div>
  );
}
