import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer, listAnalyzedCalls } from "@/lib/data";
import { computeAnalytics, MIN_EACH_FOR_COMPARE, MIN_FOR_TRENDS, MIN_FOR_WINRATE, type Analytics } from "@/lib/analytics";
import { fmtTime } from "@/lib/analysis/derive";
import { VERDICT_LABEL, fmtDate, pct } from "@/lib/format";

const VIEWS = [
  { key: "ensemble", label: "Vue d'ensemble" },
  { key: "signatures", label: "Ce qui fait signer" },
  { key: "objections", label: "Objections" },
  { key: "signaux", label: "Signaux d'achat" },
] as const;

export default async function AnalyticsPage({ searchParams }: { searchParams: Promise<{ vue?: string; exemples?: string }> }) {
  const { vue = "ensemble", exemples = "1" } = await searchParams;
  const v = (await getViewer())!;
  const calls = await listAnalyzedCalls(v.workspace.id);
  const withEx = exemples !== "0";
  const a = computeAnalytics(calls, withEx);
  const since = calls.length ? fmtDate(calls.map((c) => c.started_at).sort()[0], { day: "numeric", month: "long" }) : null;
  const hasExamples = calls.some((c) => c.is_example);

  return (
    <>
      <PageHeader title="Analytics" subtitle={since ? `${a.total} appels analysés · depuis le ${since}` : "Aucun appel analysé"} />
      <div className="mb-6 flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-white p-1 whitespace-nowrap">
          {VIEWS.map((x) => (
            <Link key={x.key} href={`/analytics?vue=${x.key}&exemples=${exemples}`} className={`rounded-full px-3 py-1.5 text-sm font-medium ${vue === x.key ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}>
              {x.label}
            </Link>
          ))}
        </div>
        {hasExamples && (
          <Link href={`/analytics?vue=${vue}&exemples=${withEx ? 0 : 1}`} className="text-sm text-muted hover:text-cta">
            {withEx ? "☑" : "☐"} Inclure les appels d&apos;exemple
          </Link>
        )}
      </div>

      {a.total === 0 ? (
        <Empty text="Vos analytics apparaîtront dès votre premier appel analysé." />
      ) : vue === "signatures" ? (
        <Signatures a={a} />
      ) : vue === "objections" ? (
        <Objections a={a} />
      ) : vue === "signaux" ? (
        <Signals a={a} />
      ) : (
        <Overview a={a} />
      )}
    </>
  );
}

function Empty({ text }: { text: string }) {
  return <div className="card p-10 text-center text-sm text-muted">{text}</div>;
}

function Bar({ value, max, cls = "bg-flugia" }: { value: number; max: number; cls?: string }) {
  return (
    <div className="h-2 flex-1 rounded-full bg-soft">
      <div className={`h-2 rounded-full ${cls}`} style={{ width: `${max ? (value / max) * 100 : 0}%` }} />
    </div>
  );
}

function Overview({ a }: { a: Analytics }) {
  const order = ["clear", "close", "uncertain", "avoidable", "not_ready"];
  const colors: Record<string, string> = { clear: "bg-good", close: "bg-good/50", uncertain: "bg-warn", avoidable: "bg-bad/50", not_ready: "bg-bad" };
  return (
    <div className="grid gap-5 lg:grid-cols-2">
      <section className="card p-6">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">Taux de closing</div>
        <div className="mt-2 flex items-baseline gap-3">
          <span className="text-4xl font-bold">{a.winRate === null ? "—" : pct(a.winRate)}</span>
          <span className="text-sm text-muted">{a.won} gagnés · {a.lost} perdus · {a.uncertain} incertains</span>
        </div>
        {a.winRate === null && <p className="mt-1 text-xs text-muted">Affiché à partir de {MIN_FOR_WINRATE} appels.</p>}
        <div className="mt-5 flex h-3 overflow-hidden rounded-full">
          {order.map((k) => a.byVerdict[k] ? <div key={k} className={colors[k]} style={{ flex: a.byVerdict[k] }} title={VERDICT_LABEL[k]} /> : null)}
        </div>
        <div className="mt-2 flex flex-wrap gap-3 text-xs text-muted">
          {order.filter((k) => a.byVerdict[k]).map((k) => (
            <span key={k} className="flex items-center gap-1.5"><span className={`h-2 w-2 rounded-full ${colors[k]}`} />{VERDICT_LABEL[k]} · {a.byVerdict[k]}</span>
          ))}
        </div>
        <div className="mt-6">
          <div className="text-sm font-semibold">Évolution hebdomadaire</div>
          {a.total < MIN_FOR_TRENDS ? (
            <p className="mt-1 text-xs text-muted">Encore {MIN_FOR_TRENDS - a.total} appels pour voir vos tendances.</p>
          ) : (
            <div className="mt-3 flex h-28 items-end gap-2">
              {a.weekly.map((w) => {
                const t = w.won + w.lost + w.uncertain;
                const max = Math.max(...a.weekly.map((x) => x.won + x.lost + x.uncertain));
                return (
                  <div key={w.week} className="flex flex-1 flex-col justify-end" title={`Semaine du ${w.week}`} style={{ height: `${(t / max) * 100}%` }}>
                    <div className="bg-bad/70" style={{ flex: w.lost }} />
                    <div className="bg-warn/70" style={{ flex: w.uncertain }} />
                    <div className="rounded-t bg-good" style={{ flex: w.won }} />
                  </div>
                );
              })}
            </div>
          )}
        </div>
      </section>

      <section className="card p-6">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">Pourquoi vous perdez</div>
        <div className="mt-2 text-sm"><b className="text-2xl">{a.lost}</b> appel{a.lost > 1 ? "s" : ""} perdu{a.lost > 1 ? "s" : ""} sur {a.total}</div>
        <div className="mt-4 space-y-2">
          {a.lostReasons.map((r) => (
            <div key={r.reason} className="flex items-center gap-3 text-sm">
              <span className="w-36 truncate">{r.reason}</span>
              <Bar value={r.count} max={a.lost} cls="bg-bad" />
              <span className="w-6 text-right text-muted">{r.count}</span>
            </div>
          ))}
        </div>
        <ul className="mt-4 divide-y divide-line text-sm">
          {a.lostCalls.slice(0, 5).map((c) => (
            <li key={c.id}>
              <Link href={`/appels/${c.id}`} className="flex justify-between py-2 hover:text-cta">
                <span>{c.name}</span>
                <span className="text-muted">{c.reason ?? "—"} · {fmtDate(c.date, { day: "numeric", month: "short" })}</span>
              </Link>
            </li>
          ))}
        </ul>
      </section>

      <Insight
        title="Objection la moins bien traitée"
        data={a.worstObjection}
        missedLabel="Soulevée par"
      />
      <Insight title="Signal d'achat le moins saisi" data={a.worstSignal} missedLabel="Manqué avec" />
    </div>
  );
}

function Insight({ title, data, missedLabel }: { title: string; data: Analytics["worstObjection"]; missedLabel: string }) {
  return (
    <section className="card relative overflow-hidden p-6">
      <div className="bg-flugia absolute inset-x-0 top-0 h-1" />
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{title}</div>
      {!data ? (
        <p className="mt-3 text-sm text-muted">Rien à signaler : tout a été bien traité.</p>
      ) : (
        <>
          <h3 className="mt-2 text-lg font-bold">{data.category}</h3>
          {data.axis && (
            <>
              <p className="mt-2 text-sm text-ink-2">{data.axis.diagnosis}</p>
              <div className="mt-3 rounded-xl bg-good-bg p-4">
                <div className="text-xs font-semibold uppercase tracking-wide text-good">À essayer</div>
                <p className="mt-1 text-sm">« {data.axis.try_phrase} »</p>
              </div>
            </>
          )}
          <Link href={`/appels/${data.callId}?onglet=coaching`} className="mt-3 inline-block text-xs text-muted hover:text-cta">
            {missedLabel} {data.callName} à {fmtTime(data.at)} →
          </Link>
        </>
      )}
    </section>
  );
}

function Signatures({ a }: { a: Analytics }) {
  if (!a.compare)
    return (
      <Empty
        text={`Pour comparer vos appels gagnés et perdus, il en faut au moins ${MIN_EACH_FOR_COMPARE} de chaque. Vous en êtes à ${a.won} gagné${a.won > 1 ? "s" : ""} et ${a.lost} perdu${a.lost > 1 ? "s" : ""}.`}
      />
    );
  const rows: [string, (p: NonNullable<Analytics["compare"]>["won"]) => string][] = [
    ["Votre temps de parole", (p) => pct(p.avgTalkRatio)],
    ["Objections bien traitées", (p) => pct(p.avgObjectionsHandled)],
    ["Signaux d'achat saisis", (p) => pct(p.avgSignalsSeized)],
    ["Durée moyenne", (p) => `${Math.round(p.avgDurationMin)} min`],
  ];
  return (
    <section className="card overflow-hidden">
      <div className="grid grid-cols-3 border-b border-line bg-softer px-6 py-3 text-xs font-semibold uppercase tracking-wide text-muted">
        <span /> <span className="text-good">Appels gagnés</span> <span className="text-bad">Appels perdus</span>
      </div>
      {rows.map(([label, f]) => (
        <div key={label} className="grid grid-cols-3 border-b border-line px-6 py-4 text-sm last:border-0">
          <span className="font-medium">{label}</span>
          <span className="font-bold">{f(a.compare!.won)}</span>
          <span className="font-bold">{f(a.compare!.lost)}</span>
        </div>
      ))}
    </section>
  );
}

function Objections({ a }: { a: Analytics }) {
  const max = Math.max(1, ...a.objections.map((o) => o.count));
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
      <section className="card p-6">
        <h3 className="font-bold">Objections les plus fréquentes</h3>
        <div className="mt-4 space-y-3">
          {a.objections.map((o) => (
            <div key={o.category}>
              <div className="flex justify-between text-sm">
                <span className="font-medium">{o.category}</span>
                <span className="text-muted">{o.count} · {Math.round((o.handled / o.count) * 100)} % bien traitées</span>
              </div>
              <div className="mt-1.5 flex"><Bar value={o.count} max={max} /></div>
            </div>
          ))}
        </div>
      </section>
      <section className="card p-6">
        <h3 className="font-bold">Vos réponses qui ont marché</h3>
        <p className="text-xs text-muted">Reprises de vos appels gagnés.</p>
        <div className="mt-4 space-y-4">
          {a.winningAnswers.length === 0 && <p className="text-sm text-muted">Elles apparaîtront après vos premiers appels gagnés.</p>}
          {a.winningAnswers.map((w, i) => (
            <div key={i} className="rounded-xl bg-softer p-4 text-sm">
              <p className="italic text-ink-2">« {w.prospect} »</p>
              <p className="mt-2 border-l-4 border-good pl-3 font-medium">« {w.rep} »</p>
              <Link href={`/appels/${w.callId}`} className="mt-2 block text-xs text-muted hover:text-cta">
                {w.callName} · appel gagné · {fmtDate(w.date, { day: "numeric", month: "long" })}
              </Link>
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}

function Signals({ a }: { a: Analytics }) {
  const max = Math.max(1, ...a.signals.map((s) => s.count));
  return (
    <div className="grid gap-5 lg:grid-cols-[1fr_1.3fr]">
      <section className="card p-6">
        <h3 className="font-bold">Signaux d&apos;achat repérés</h3>
        <div className="mt-4 space-y-3">
          {a.signals.map((s) => (
            <div key={s.category}>
              <div className="flex justify-between text-sm">
                <span className="font-medium">{s.category}</span>
                <span className="text-muted">{s.seized}/{s.count} saisis</span>
              </div>
              <div className="mt-1.5 flex"><Bar value={s.count} max={max} /></div>
            </div>
          ))}
        </div>
      </section>
      <section className="card p-6">
        <h3 className="font-bold">À rattraper</h3>
        <p className="text-xs text-muted">{a.missedSignals.length} signal{a.missedSignals.length > 1 ? "s" : ""} manqué{a.missedSignals.length > 1 ? "s" : ""} sur des appels perdus.</p>
        <div className="mt-4 space-y-4">
          {a.missedSignals.map((m, i) => (
            <div key={i} className="rounded-xl bg-softer p-4 text-sm">
              <div className="flex justify-between text-xs">
                <span className="chip bg-bad-bg text-bad">{m.category}</span>
                <Link href={`/appels/${m.callId}`} className="text-muted hover:text-cta">{m.callName} · {fmtDate(m.date, { day: "numeric", month: "short" })}</Link>
              </div>
              <p className="mt-2 italic text-ink-2">« {m.quote} »</p>
              {m.suggestion && (
                <p className="mt-2 border-l-4 border-good pl-3"><span className="text-xs font-semibold text-good">À dire : </span>« {m.suggestion} »</p>
              )}
            </div>
          ))}
        </div>
      </section>
    </div>
  );
}
