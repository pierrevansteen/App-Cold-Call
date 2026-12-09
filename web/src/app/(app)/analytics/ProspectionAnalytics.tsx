import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { CHANGE_SERIES, getProspectionStats, type Period, type ProspectSource, type ProspectionStats } from "@/lib/prospects/analytics";
import { fmtDate } from "@/lib/format";

const PERIODS: { key: Period; label: string }[] = [
  { key: "jour", label: "Par jour" },
  { key: "semaine", label: "Par semaine" },
  { key: "mois", label: "Par mois" },
];
const SOURCES: { key: ProspectSource; label: string }[] = [
  { key: "tous", label: "Toute la prospection" },
  { key: "recrutement", label: "Recrutement" },
  { key: "maps", label: "Maps" },
];
const RANGE: Record<Period, string> = { jour: "30 derniers jours", semaine: "12 dernières semaines", mois: "12 derniers mois" };

/** Onglets Analytics : Prospection (par défaut) | Appels. */
export function SectionTabs({ current }: { current: "prospection" | "appels" | "whatsapp" }) {
  const tabs = [
    { key: "prospection", label: "Prospection", href: "/analytics" },
    { key: "appels", label: "Appels réalisés", href: "/analytics?section=appels" },
    { key: "whatsapp", label: "WhatsApp", href: "/analytics?section=whatsapp" },
  ] as const;
  return (
    <nav className="mb-5 flex gap-6 border-b border-line" aria-label="Sections d'Analytics">
      {tabs.map((t) => (
        <Link key={t.key} href={t.href} aria-current={current === t.key ? "page" : undefined} className={`-mb-px border-b-2 pb-2.5 text-sm font-semibold ${current === t.key ? "border-cta text-cta" : "border-transparent text-muted hover:text-ink"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

export async function ProspectionAnalytics({ sp }: { sp: { periode?: string; source?: string } }) {
  const period: Period = sp.periode === "semaine" || sp.periode === "mois" ? sp.periode : "jour";
  const source: ProspectSource = sp.source === "recrutement" || sp.source === "maps" ? sp.source : "tous";
  const v = (await getViewer())!;
  const s = await getProspectionStats(v.workspace.id, { period, source });
  const href = (p: { periode?: Period; source?: ProspectSource }) => {
    const q = new URLSearchParams();
    if ((p.periode ?? period) !== "jour") q.set("periode", p.periode ?? period);
    if ((p.source ?? source) !== "tous") q.set("source", p.source ?? source);
    return `/analytics${q.size ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHeader title="Analytics" subtitle={`${s.total.toLocaleString("fr-FR")} prospect${s.total > 1 ? "s" : ""} suivi${s.total > 1 ? "s" : ""} · performance de la prospection`} />
      <SectionTabs current="prospection" />

      {/* Filtres : une seule ligne au-dessus des graphiques */}
      <div className="mb-5 flex flex-wrap items-center gap-3">
        <Segmented items={SOURCES.map((x) => ({ ...x, href: href({ source: x.key }) }))} current={source} label="Source" />
        <Segmented items={PERIODS.map((x) => ({ ...x, href: href({ periode: x.key }) }))} current={period} label="Période" />
      </div>

      <div className="space-y-5">
        <Funnel s={s} />
        <Changes s={s} period={period} />
      </div>
    </>
  );
}

function Segmented({ items, current, label }: { items: { key: string; label: string; href: string }[]; current: string; label: string }) {
  return (
    <div className="flex max-w-full gap-1 overflow-x-auto whitespace-nowrap rounded-full border border-line bg-white p-1" role="group" aria-label={label}>
      {items.map((x) => (
        <Link key={x.key} href={x.href} aria-current={current === x.key ? "true" : undefined} className={`rounded-full px-3 py-1.5 text-sm font-medium ${current === x.key ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}>
          {x.label}
        </Link>
      ))}
    </div>
  );
}

/** Tunnel : nombre de prospects dans chaque statut, dans l'ordre de progression (bâtonnets horizontaux, une seule couleur). */
function Funnel({ s }: { s: ProspectionStats }) {
  const max = Math.max(1, ...s.funnel.map((f) => f.count), ...s.exits.map((f) => f.count));
  const pct = (n: number) => (s.total ? `${Math.round((n / s.total) * 100)} %` : "—");
  const Row = ({ label, count, muted }: { label: string; count: number; muted?: boolean }) => (
    <div className="grid grid-cols-[120px_1fr_88px] items-center gap-3 text-sm sm:grid-cols-[150px_1fr_110px]">
      <span className={muted ? "text-muted" : "font-medium"}>{label}</span>
      <div className="h-6" title={`${label} : ${count.toLocaleString("fr-FR")} (${pct(count)})`}>
        <div className={`h-full rounded-r-[4px] ${muted ? "bg-[#9aa3b2]" : "bg-[#257de0]"}`} style={{ width: count ? `max(3px, ${(count / max) * 100}%)` : 0 }} />
      </div>
      <span className="text-right tabular-nums">
        <b className="font-semibold">{count.toLocaleString("fr-FR")}</b> <span className="text-muted">· {pct(count)}</span>
      </span>
    </div>
  );
  return (
    <section className="card p-6">
      <h2 className="text-base font-bold">Tunnel de prospection</h2>
      <p className="mt-0.5 text-xs text-muted">Nombre de prospects actuellement dans chaque statut, dans l&apos;ordre de progression.</p>
      {s.total === 0 ? (
        <p className="mt-4 text-sm text-muted">Aucun prospect pour l&apos;instant.</p>
      ) : (
        <div className="mt-4 space-y-2">
          {s.funnel.map((f) => <Row key={f.key} label={f.label} count={f.count} />)}
          <div className="my-3 border-t border-line" />
          {s.exits.map((f) => <Row key={f.key} label={f.label} count={f.count} muted />)}
        </div>
      )}
    </section>
  );
}

/** Changements de statut par période : bâtonnets empilés par statut d'arrivée, survol détaillé, tableau des données. */
function Changes({ s, period }: { s: ProspectionStats; period: Period }) {
  const max = Math.max(1, ...s.buckets.map((b) => b.total));
  const every = period === "jour" ? 5 : 2; // étiquettes de l'axe : une sur N pour éviter les collisions
  return (
    <section className="card p-6">
      <div className="flex flex-wrap items-baseline justify-between gap-2">
        <div>
          <h2 className="text-base font-bold">Changements de statut · {RANGE[period]}</h2>
          <p className="mt-0.5 text-xs text-muted">
            Nouveaux statuts attribués aux prospects, par statut d&apos;arrivée. {s.changes.toLocaleString("fr-FR")} changement{s.changes > 1 ? "s" : ""} sur la période.
            {s.historySince ? ` Historique enregistré depuis le ${fmtDate(s.historySince, { day: "numeric", month: "long" })}.` : " L'historique démarre avec cette version : les prochains changements de statut apparaîtront ici."}
          </p>
        </div>
      </div>

      {/* Légende (toujours présente : plusieurs séries) */}
      <ul className="mt-4 flex flex-wrap gap-x-4 gap-y-1.5 text-xs text-ink-2">
        {CHANGE_SERIES.map((x) => (
          <li key={x.key} className="flex items-center gap-1.5">
            <span className="h-2.5 w-2.5 rounded-sm" style={{ background: x.color }} aria-hidden />
            {x.label}
          </li>
        ))}
      </ul>

      <div className="mt-4 flex">
        <div className="-mt-1.5 flex h-[calc(14rem+0.75rem)] w-8 shrink-0 flex-col justify-between pr-1.5 pb-0 text-right text-[11px] tabular-nums text-muted" aria-hidden>
          <span>{max}</span>
          <span>0</span>
        </div>
        <div className="relative min-w-0 flex-1">
          <div className="pointer-events-none absolute inset-x-0 top-0 border-t border-dashed border-line" aria-hidden />
          <div className="flex h-56 items-end gap-[2px] border-b border-line pb-0" role="img" aria-label={`Changements de statut, ${RANGE[period]}`}>
            {s.buckets.map((b) => (
              <div key={b.key} className="group relative flex h-full min-w-0 flex-1 flex-col justify-end" tabIndex={0}>
                {/* Zone de survol plus grande que la barre */}
                <div className="flex flex-col-reverse gap-[2px]" style={{ height: `${(b.total / max) * 100}%` }}>
                  {CHANGE_SERIES.map((x, i) => {
                    const n = b.counts[x.key] ?? 0;
                    if (!n) return null;
                    const top = CHANGE_SERIES.slice(i + 1).every((y) => !(b.counts[y.key] ?? 0));
                    return <div key={x.key} className={top ? "rounded-t-[4px]" : ""} style={{ background: x.color, flexGrow: n, flexBasis: 0, minHeight: 2 }} />;
                  })}
                </div>
                <div className="pointer-events-none absolute bottom-full left-1/2 z-10 mb-2 hidden w-48 -translate-x-1/2 rounded-xl border border-line bg-white p-2.5 text-xs shadow-lg group-hover:block group-focus:block">
                  <div className="mb-1 font-semibold">{b.label} · {b.total} changement{b.total > 1 ? "s" : ""}</div>
                  {b.total === 0 ? (
                    <div className="text-muted">Aucun</div>
                  ) : (
                    CHANGE_SERIES.filter((x) => b.counts[x.key]).map((x) => (
                      <div key={x.key} className="flex items-center justify-between gap-2">
                        <span className="flex items-center gap-1.5"><span className="h-2 w-2 rounded-sm" style={{ background: x.color }} />{x.label.replace(/ \(.*/, "")}</span>
                        <b className="tabular-nums">{b.counts[x.key]}</b>
                      </div>
                    ))
                  )}
                </div>
              </div>
            ))}
          </div>
          <div className="mt-1.5 flex gap-[2px] text-[11px] text-muted" aria-hidden>
            {s.buckets.map((b, i) => (
              <span key={b.key} className="min-w-0 flex-1 overflow-visible whitespace-nowrap text-center">{i % every === 0 || i === s.buckets.length - 1 ? b.label : ""}</span>
            ))}
          </div>
        </div>
      </div>

      <details className="mt-4 text-sm">
        <summary className="cursor-pointer text-xs font-semibold text-muted hover:text-cta">Voir les données en tableau (du plus récent au plus ancien)</summary>
        <div className="mt-2 overflow-x-auto">
          <table className="w-full min-w-[640px] text-xs">
            <thead className="text-left text-muted">
              <tr className="border-b border-line">
                <th className="py-1.5 pr-3 font-semibold">Période</th>
                {CHANGE_SERIES.map((x) => <th key={x.key} className="px-2 py-1.5 text-right font-semibold">{x.label.replace(/ \(.*/, "")}</th>)}
                <th className="py-1.5 pl-2 text-right font-semibold">Total</th>
              </tr>
            </thead>
            <tbody>
              {[...s.buckets].reverse().map((b) => (
                <tr key={b.key} className="border-b border-line last:border-0">
                  <td className="py-1 pr-3">{b.label}</td>
                  {CHANGE_SERIES.map((x) => <td key={x.key} className="px-2 py-1 text-right tabular-nums">{b.counts[x.key] ?? 0}</td>)}
                  <td className="py-1 pl-2 text-right font-semibold tabular-nums">{b.total}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </details>
    </section>
  );
}
