import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { listProspects, listWatchlists } from "@/lib/prospects/data";
import { ROLE_BY_KEY } from "@/lib/prospects/roles";
import { ACTIVITY_LABEL, COUNTRY_LABEL, INDUSTRY_LABEL, LANGUAGE_LABEL, SIZE_LABEL, STATUSES, STATUS_BY_KEY } from "@/lib/prospects/taxonomy";
import { fmtDate, relativeDay } from "@/lib/format";
import { RefreshButton } from "./RefreshButton";

export const dynamic = "force-dynamic";

const PERIODS = [
  { key: "jour", label: "Aujourd'hui", days: 0 },
  { key: "semaine", label: "7 jours", days: 7 },
  { key: "mois", label: "30 jours", days: 30 },
] as const;

function sinceFor(days: number) {
  const d = new Date();
  if (days === 0) {
    // Début de journée à Bruxelles (≈ minuit local)
    const local = new Date(d.toLocaleString("en-US", { timeZone: "Europe/Brussels" }));
    d.setTime(d.getTime() - (local.getHours() * 3600 + local.getMinutes() * 60 + local.getSeconds()) * 1000);
    return d;
  }
  d.setDate(d.getDate() - days);
  return d;
}

export default async function Prospects({ searchParams }: { searchParams: Promise<{ liste?: string; p?: string; statut?: string; q?: string }> }) {
  const sp = await searchParams;
  const v = (await getViewer())!;
  const lists = await listWatchlists(v.workspace.id);
  const period = PERIODS.find((p) => p.key === sp.p) ?? PERIODS[0];
  const list = lists.find((l) => l.id === sp.liste);
  const rows = lists.length ? await listProspects(v.workspace.id, { since: sinceFor(period.days), watchlistId: list?.id, status: sp.statut, q: sp.q }) : [];
  const lastRun = lists.map((l) => l.last_run_at).filter(Boolean).sort().at(-1) ?? null;
  const lastError = lists.find((l) => l.last_error)?.last_error;
  const qs = (patch: Record<string, string | undefined>) => {
    const p = new URLSearchParams(Object.entries({ liste: sp.liste, p: sp.p, statut: sp.statut, q: sp.q, ...patch }).filter(([, x]) => x) as [string, string][]);
    return `/prospects${p.size ? `?${p}` : ""}`;
  };

  return (
    <>
      <PageHeader
        title="Prospects"
        subtitle={lastRun ? `Entreprises qui recrutent sur des postes que FLUGIA peut prendre en charge · mis à jour ${relativeDay(lastRun).toLowerCase()}` : "Entreprises qui recrutent sur des postes que FLUGIA peut prendre en charge"}
      >
        <Link href="/prospects/listes" className="btn btn-ghost">Listes suivies</Link>
        {lists.length > 0 && !isDemo && <RefreshButton />}
      </PageHeader>

      {isDemo && <p className="mb-4 rounded-xl bg-warn-bg p-3 text-sm text-warn">La prospection a besoin de la base de données : indisponible en mode démo.</p>}
      {lastError && (
        <p className="mb-4 rounded-xl bg-warn-bg p-3 text-sm text-warn">
          Dernière mise à jour incomplète : {lastError} <Link href="/reglages/integrations" className="underline">Réglages › Intégrations</Link>
        </p>
      )}

      {!lists.length ? (
        <section className="card p-8 text-center">
          <h2 className="text-lg font-bold">Suivez les entreprises qui recrutent</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
            Choisissez les postes que FLUGIA peut remplacer (accueil, comptabilité, marketing…), les pays, les secteurs, la taille d&apos;entreprise et la langue.
            Chaque matin, les nouvelles offres correspondantes apparaissent ici, avec les recruteurs à contacter.
          </p>
          <Link href="/prospects/listes?nouvelle=1" className="btn btn-primary mt-5">Créer ma première liste</Link>
        </section>
      ) : (
        <>
          <div className="mb-3 flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-white p-1 whitespace-nowrap">
            <Link href={qs({ liste: undefined })} className={`rounded-full px-3 py-1.5 text-sm font-medium ${!list ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}>Toutes les listes</Link>
            {lists.map((l) => (
              <Link key={l.id} href={qs({ liste: l.id })} className={`rounded-full px-3 py-1.5 text-sm font-medium ${list?.id === l.id ? "bg-cta text-white" : "text-ink-2 hover:text-cta"} ${l.active ? "" : "opacity-60"}`}>
                {l.name}
              </Link>
            ))}
          </div>

          <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
            <div className="flex gap-1 rounded-full border border-line bg-white p-1">
              {PERIODS.map((p) => (
                <Link key={p.key} href={qs({ p: p.key === "jour" ? undefined : p.key })} className={`rounded-full px-3 py-1.5 text-sm font-medium ${p.key === period.key ? "bg-ink text-white" : "text-ink-2 hover:text-cta"}`}>
                  {p.label}
                </Link>
              ))}
            </div>
            <form className="flex w-full flex-wrap gap-2 sm:w-auto">
              {sp.liste && <input type="hidden" name="liste" value={sp.liste} />}
              {sp.p && <input type="hidden" name="p" value={sp.p} />}
              <select name="statut" defaultValue={sp.statut ?? ""} className="input w-auto">
                <option value="">Tous les statuts actifs</option>
                {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
              <input name="q" defaultValue={sp.q ?? ""} placeholder="Entreprise ou poste…" className="input w-full sm:w-56" />
              <button className="btn btn-ghost">Filtrer</button>
            </form>
          </div>

          <div className="card overflow-hidden">
            <div className="hidden grid-cols-[1.6fr_2fr_0.9fr_1fr] gap-4 border-b border-line bg-softer px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted md:grid">
              <span>Entreprise</span><span>Recrute</span><span>Contacts</span><span>Suivi</span>
            </div>
            {rows.length === 0 && (
              <p className="p-8 text-center text-sm text-muted">
                {period.key === "jour" ? "Pas encore de nouvelle offre aujourd'hui. " : "Aucune offre sur cette période. "}
                {period.key !== "mois" && <Link className="text-cta underline" href={qs({ p: "mois" })}>Voir les 30 derniers jours</Link>}
              </p>
            )}
            {rows.map(({ company: c, offers, contacts, lastActivity }) => {
              const roles = [...new Set(offers.flatMap((o) => o.flugia_roles))];
              const langs = [...new Set(offers.map((o) => o.language).filter(Boolean))] as string[];
              const st = STATUS_BY_KEY[c.status];
              return (
                <Link key={c.id} href={`/prospects/${c.id}`} className="grid grid-cols-1 gap-2 border-b border-line px-5 py-3.5 last:border-0 hover:bg-softer md:grid-cols-[1.6fr_2fr_0.9fr_1fr] md:items-center md:gap-4">
                  <div className="min-w-0">
                    <div className="truncate font-semibold">{c.name}</div>
                    <div className="mt-1 flex flex-wrap gap-1">
                      {c.industry && <span className="chip bg-soft text-ink-2">{INDUSTRY_LABEL[c.industry]}</span>}
                      {c.size && <span className="chip bg-soft text-ink-2">{SIZE_LABEL[c.size]}</span>}
                      {c.country && <span className="chip bg-softer text-muted">{COUNTRY_LABEL[c.country] ?? c.country}</span>}
                      {langs.map((l) => <span key={l} className="chip bg-softer text-muted">{LANGUAGE_LABEL[l] ?? l}</span>)}
                    </div>
                  </div>
                  <div className="min-w-0 text-sm">
                    {offers.slice(0, 2).map((o) => (
                      <div key={o.id} className="truncate">
                        {o.title} <span className="text-xs text-muted">· {o.location ?? ""} · {fmtDate(o.published_at ?? o.created_at, { day: "numeric", month: "short" })}</span>
                      </div>
                    ))}
                    {offers.length > 2 && <div className="text-xs text-muted">+ {offers.length - 2} autre{offers.length > 3 ? "s" : ""} offre{offers.length > 3 ? "s" : ""}</div>}
                    <div className="mt-1 flex flex-wrap gap-1">
                      {roles.map((r) => <span key={r} className="chip bg-good-bg text-good">{ROLE_BY_KEY[r]?.manager.split(",")[0] ?? r} · {ROLE_BY_KEY[r]?.label}</span>)}
                    </div>
                  </div>
                  <div className="text-sm text-ink-2">{contacts ? `${contacts} contact${contacts > 1 ? "s" : ""}` : <span className="text-muted">À trouver</span>}</div>
                  <div className="flex flex-col items-start gap-1">
                    <span className={`chip ${st?.tone ?? "bg-soft"}`}>{st?.label ?? c.status}</span>
                    {lastActivity && <span className="text-xs text-muted">{ACTIVITY_LABEL[lastActivity.kind]} · {fmtDate(lastActivity.happened_at, { day: "numeric", month: "short" })}</span>}
                  </div>
                </Link>
              );
            })}
          </div>
        </>
      )}
    </>
  );
}
