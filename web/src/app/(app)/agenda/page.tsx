import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { OutcomeBadge } from "@/components/Badges";
import { getViewer, listCalls } from "@/lib/data";
import { calendarConfigured, listCalendarAccounts, listEvents, type CalEvent } from "@/lib/calendar";
import { isDemo } from "@/lib/supabase/server";
import { DisconnectButton } from "./DisconnectButton";
import type { Call } from "@/lib/types";

export const dynamic = "force-dynamic";

const TZ = "Europe/Brussels";
const dayKey = (iso: string) => new Intl.DateTimeFormat("fr-CA", { timeZone: TZ }).format(new Date(iso)); // AAAA-MM-JJ
const hour = (iso: string) => new Intl.DateTimeFormat("fr-BE", { timeZone: TZ, hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
const PLATFORM = { meet: "Google Meet", teams: "Teams", zoom: "Zoom" } as const;
const PROVIDER = { google: "Google Agenda", microsoft: "Outlook" } as const;

function weekStart(offset: number) {
  const d = new Date();
  d.setHours(0, 0, 0, 0);
  d.setDate(d.getDate() - ((d.getDay() + 6) % 7) + offset * 7);
  return d;
}

/** Appel enregistré correspondant à une réunion : démarré entre 15 min avant et la fin de l'événement. */
function matchCall(e: CalEvent, calls: Call[]) {
  if (e.allDay) return null;
  const s = new Date(e.start).getTime() - 15 * 60_000;
  const end = new Date(e.end).getTime();
  return calls.find((c) => {
    const t = new Date(c.started_at).getTime();
    return t >= s && t <= end;
  }) ?? null;
}

export default async function Agenda({ searchParams }: { searchParams: Promise<{ semaine?: string; ok?: string; erreur?: string }> }) {
  const sp = await searchParams;
  const offset = Number(sp.semaine ?? 0) || 0;
  const v = (await getViewer())!;
  const from = weekStart(offset);
  const to = new Date(from);
  to.setDate(to.getDate() + 7);

  const [accounts, { events, errors }, calls] = isDemo
    ? [[], { events: [] as CalEvent[], errors: [] as { email: string; error: string }[] }, [] as Call[]]
    : await Promise.all([listCalendarAccounts(v.user_id), listEvents(v.user_id, from, to), listCalls(v.workspace.id)]);
  const realCalls = calls.filter((c) => !c.is_example);

  const days = Array.from({ length: 7 }, (_, i) => {
    const d = new Date(from);
    d.setDate(d.getDate() + i);
    return d;
  });
  const today = dayKey(new Date().toISOString());
  const label = (d: Date) => new Intl.DateTimeFormat("fr-BE", { timeZone: TZ, weekday: "long", day: "numeric", month: "long" }).format(d);
  const range = `${new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short" }).format(from)} – ${new Intl.DateTimeFormat("fr-BE", { day: "numeric", month: "short", year: "numeric" }).format(new Date(to.getTime() - 86400000))}`;

  return (
    <>
      <PageHeader title="Agenda" subtitle={range}>
        <div className="flex items-center gap-1 rounded-full border border-line bg-white p-1">
          <Link href={`/agenda?semaine=${offset - 1}`} className="rounded-full px-3 py-1 text-sm hover:text-cta" aria-label="Semaine précédente">←</Link>
          <Link href="/agenda" className={`rounded-full px-3 py-1 text-sm font-medium ${offset === 0 ? "bg-cta text-white" : "hover:text-cta"}`}>Cette semaine</Link>
          <Link href={`/agenda?semaine=${offset + 1}`} className="rounded-full px-3 py-1 text-sm hover:text-cta" aria-label="Semaine suivante">→</Link>
        </div>
      </PageHeader>

      {sp.ok && <p className="mb-4 rounded-xl bg-good-bg p-3 text-sm text-good">{PROVIDER[sp.ok as "google"] ?? "Agenda"} connecté.</p>}
      {sp.erreur && (
        <p className="mb-4 rounded-xl bg-bad-bg p-3 text-sm text-bad">
          {sp.erreur === "config" ? "Cette connexion n'est pas encore configurée par l'administrateur de FLUGIA Appels." : "La connexion à l'agenda n'a pas abouti. Réessayez."}
        </p>
      )}
      {errors.map((e) => (
        <p key={e.email} className="mb-4 rounded-xl bg-warn-bg p-3 text-sm text-warn">
          Impossible de lire l&apos;agenda {e.email} ({e.error}). Déconnectez-le puis reconnectez-le.
        </p>
      ))}

      <section className="card mb-5 flex flex-wrap items-center gap-3 p-4">
        <span className="text-sm font-semibold">Agendas</span>
        {accounts.map((a) => (
          <span key={a.id} className="chip border border-line bg-white text-ink-2">
            {PROVIDER[a.provider]} · {a.email}
            <DisconnectButton id={a.id} />
          </span>
        ))}
        {accounts.length === 0 && <span className="text-sm text-muted">Aucun agenda connecté.</span>}
        <div className="ml-auto flex flex-wrap gap-2">
          {(["google", "microsoft"] as const).map((p) => (
            <a
              key={p}
              href={`/api/calendar/${p}/start`}
              className={`btn ${calendarConfigured(p) && !isDemo ? "btn-ghost" : "pointer-events-none btn-ghost opacity-50"}`}
              title={calendarConfigured(p) ? undefined : "Bientôt disponible"}
            >
              + {PROVIDER[p]}
            </a>
          ))}
        </div>
      </section>

      {accounts.length === 0 ? (
        <section className="card p-10 text-center">
          <h2 className="text-lg font-bold">Toutes vos réunions au même endroit</h2>
          <p className="mx-auto mt-2 max-w-md text-sm text-muted">
            Connectez un ou plusieurs agendas Google ou Outlook : vos réunions de la semaine s&apos;affichent ici, avec leur lien de connexion et
            l&apos;appel enregistré correspondant. Vous pouvez connecter plusieurs comptes.
          </p>
        </section>
      ) : (
        <div className="space-y-4">
          {days.map((d) => {
            const k = dayKey(d.toISOString());
            const list = events.filter((e) => dayKey(e.start) === k);
            return (
              <section key={k} className={`card overflow-hidden ${k === today ? "ring-2 ring-cta/30" : ""}`}>
                <div className={`flex items-center justify-between border-b border-line px-5 py-2.5 ${k === today ? "bg-soft" : "bg-softer"}`}>
                  <span className="text-sm font-semibold capitalize">{label(d)}</span>
                  <span className="text-xs text-muted">{list.length ? `${list.length} réunion${list.length > 1 ? "s" : ""}` : "Rien de prévu"}</span>
                </div>
                {list.map((e) => {
                  const call = matchCall(e, realCalls);
                  const past = new Date(e.end).getTime() < Date.now();
                  return (
                    <div key={e.id} className={`flex flex-wrap items-center gap-x-4 gap-y-2 border-b border-line px-5 py-3 last:border-0 ${past && !call ? "opacity-70" : ""}`}>
                      <div className="w-24 shrink-0 text-sm tabular-nums text-ink-2">{e.allDay ? "Journée" : `${hour(e.start)} – ${hour(e.end)}`}</div>
                      <div className="min-w-0 flex-1">
                        <div className="truncate font-semibold">{e.title}</div>
                        <div className="flex items-center gap-1.5 text-xs text-muted">
                          <span className="h-2 w-2 rounded-full" style={{ background: e.color ?? "var(--color-cta)" }} />
                          {e.calendar} · {e.account}
                          {e.attendees > 0 && <> · {e.attendees} participant{e.attendees > 1 ? "s" : ""}</>}
                        </div>
                      </div>
                      <div className="flex items-center gap-2">
                        {call ? (
                          <Link href={`/appels/${call.id}`} className="flex items-center gap-2 rounded-full border border-line px-3 py-1 text-xs font-semibold hover:border-cta">
                            Appel enregistré <OutcomeBadge call={call} />
                          </Link>
                        ) : (
                          e.platform && <span className="chip bg-soft text-ink-2">{PLATFORM[e.platform]}</span>
                        )}
                        {e.link && !past && (
                          <a href={e.link} target="_blank" rel="noreferrer" className="btn btn-primary py-1.5 text-xs">Rejoindre</a>
                        )}
                      </div>
                    </div>
                  );
                })}
              </section>
            );
          })}
          <p className="text-xs text-muted">
            Pour enregistrer une réunion : cliquez sur « Rejoindre », puis sur l&apos;icône FLUGIA dans Chrome. L&apos;appel s&apos;affichera ici une fois enregistré.
          </p>
        </div>
      )}
    </>
  );
}
