import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { OutcomeBadge } from "@/components/Badges";
import { IconCheck, IconSpark } from "@/components/icons";
import { getViewer, listAnalyzedCalls, listCalls, usedCalls } from "@/lib/data";
import { computeAnalytics } from "@/lib/analytics";
import { onboardingSteps } from "@/lib/onboarding";
import { callName, fmtDate, pct, relativeDay } from "@/lib/format";

export default async function Home() {
  const v = (await getViewer())!;
  const [calls, analyzed, used, ob] = await Promise.all([
    listCalls(v.workspace.id),
    listAnalyzedCalls(v.workspace.id),
    usedCalls(v.workspace.id),
    onboardingSteps(v),
  ]);
  const real = calls.filter((c) => !c.is_example);
  const examples = calls.filter((c) => c.is_example);
  const stats = computeAnalytics(analyzed, false);
  const firstName = v.full_name.split(" ")[0];
  const limit = v.workspace.trial_calls_limit;

  return (
    <>
      <PageHeader title={`Bonjour, ${firstName}`} subtitle={fmtDate(new Date().toISOString(), { weekday: "long", day: "numeric", month: "long" })} />

      <div className="grid gap-5 lg:grid-cols-3">
        {/* Bloc principal */}
        <section className="card relative overflow-hidden p-7 lg:col-span-2">
          <div className="bg-flugia absolute inset-x-0 top-0 h-1" />
          {real.length === 0 ? (
            <>
              <span className="chip bg-soft text-cta"><IconSpark className="h-3.5 w-3.5" /> Prochaine étape</span>
              <h2 className="mt-3 text-xl font-bold">Enregistrez votre premier appel</h2>
              {ob.extension ? (
                <>
                  <p className="mt-2 max-w-xl text-sm text-ink-2">
                    <span className="chip mr-1 bg-good-bg text-good"><IconCheck className="h-3 w-3" /> Extension connectée</span>
                    Ouvrez votre Google Meet, Teams ou Zoom dans Chrome, cliquez sur l&apos;icône FLUGIA puis sur
                    « Démarrer l&apos;enregistrement ». Résumé, coaching et email de suivi arrivent quelques minutes après la fin de l&apos;appel.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <a href="https://meet.google.com/new" target="_blank" rel="noreferrer" className="btn btn-primary">Ouvrir un Google Meet de test</a>
                    <Link href="/appels/nouveau#import" className="btn btn-ghost">Importer un enregistrement</Link>
                  </div>
                </>
              ) : (
                <>
                  <p className="mt-2 max-w-xl text-sm text-ink-2">
                    Installez l&apos;extension FLUGIA, ouvrez votre Google Meet, Teams ou Zoom dans Chrome et cliquez sur l&apos;icône FLUGIA.
                    Résumé, coaching et email de suivi arrivent quelques minutes après la fin de l&apos;appel.
                  </p>
                  <div className="mt-5 flex flex-wrap gap-2">
                    <Link href="/appels/nouveau" className="btn btn-primary">Installer l&apos;extension</Link>
                    <Link href="/appels/nouveau#import" className="btn btn-ghost">Importer un enregistrement</Link>
                  </div>
                </>
              )}
            </>
          ) : (
            <>
              <h2 className="text-lg font-bold">Derniers appels</h2>
              <ul className="mt-3 divide-y divide-line">
                {real.slice(0, 5).map((c) => (
                  <li key={c.id}>
                    <Link href={`/appels/${c.id}`} className="flex items-center justify-between gap-3 py-3 hover:text-cta">
                      <div>
                        <div className="font-semibold">{callName(c)}</div>
                        <div className="text-xs text-muted">{relativeDay(c.started_at)}</div>
                      </div>
                      <OutcomeBadge call={c} />
                    </Link>
                  </li>
                ))}
              </ul>
            </>
          )}

          {v.workspace.plan === "trial" && (
            <div className="mt-7 rounded-2xl bg-softer p-4">
              <div className="flex items-baseline justify-between">
                <div className="text-sm font-semibold">Essai gratuit · {limit - used} appel{limit - used > 1 ? "s" : ""} restant{limit - used > 1 ? "s" : ""}</div>
                <div className="text-xs text-muted">Sans carte bancaire</div>
              </div>
              <div className="mt-3 h-2 rounded-full bg-white">
                <div className="bg-flugia h-2 rounded-full" style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} />
              </div>
              <div className="mt-2 text-xs text-muted">{used} / {limit} appels analysés. Vous serez prévenu avant la fin.</div>
            </div>
          )}
        </section>

        {/* Bien démarrer */}
        <section id="demarrage" className="card p-6">
          <div className="flex items-center justify-between">
            <h2 className="font-bold">Bien démarrer</h2>
            <span className="text-xs font-semibold text-muted">{ob.done}/{ob.total}</span>
          </div>
          <ul className="mt-4 space-y-2">
            {ob.steps.map((s) => (
              <li key={s.label}>
                <Link href={s.href} className="flex items-center gap-3 rounded-lg p-1.5 text-sm hover:bg-softer">
                  <span className={`grid h-5 w-5 place-items-center rounded-full ${s.done ? "bg-good text-white" : "border border-line"}`}>
                    {s.done && <IconCheck className="h-3 w-3" />}
                  </span>
                  <span className={s.done ? "text-muted line-through" : ""}>{s.label}</span>
                </Link>
              </li>
            ))}
          </ul>
        </section>
      </div>

      {/* Chiffres */}
      <section className="mt-5 grid gap-5 sm:grid-cols-3">
        <Stat label="Appels analysés" value={String(stats.total)} hint={stats.total ? `${stats.won} gagnés · ${stats.lost} perdus` : "Vos chiffres apparaîtront après votre premier appel."} />
        <Stat label="Taux de closing" value={stats.winRate === null ? "—" : pct(stats.winRate)} hint="Calculé à partir de 5 appels." />
        <Stat label="Objection n°1" value={stats.objections[0]?.category ?? "—"} hint="Les exemples ne sont pas comptés." />
      </section>

      {examples.length > 0 && (
        <section className="mt-8">
          <h2 className="font-bold">Appels d&apos;exemple</h2>
          <p className="text-sm text-muted">Pour voir ce que FLUGIA produit sur un vrai appel.</p>
          <div className="mt-4 grid gap-4 md:grid-cols-3">
            {examples.map((c) => (
              <Link key={c.id} href={`/appels/${c.id}`} className="card group p-5 transition hover:border-cta">
                <div className="flex items-center justify-between">
                  <OutcomeBadge call={c} />
                  <span className="text-xs text-muted">Exemple</span>
                </div>
                <div className="mt-3 font-semibold group-hover:text-cta">{callName(c)}</div>
                <p className="mt-1 line-clamp-3 text-sm text-ink-2">{c.verdict_reason}</p>
              </Link>
            ))}
          </div>
        </section>
      )}
    </>
  );
}

function Stat({ label, value, hint }: { label: string; value: string; hint: string }) {
  return (
    <div className="card p-5">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-2 text-2xl font-bold">{value}</div>
      <div className="mt-1 text-xs text-muted">{hint}</div>
    </div>
  );
}
