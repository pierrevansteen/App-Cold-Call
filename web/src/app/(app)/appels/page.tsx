import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { OutcomeBadge } from "@/components/Badges";
import { AutoRefresh } from "./[id]/AutoRefresh";
import { getViewer, listCalls } from "@/lib/data";
import { VERDICT_LABEL, callName, fmtDuration, relativeDay } from "@/lib/format";
import { isSalesCall, type Call } from "@/lib/types";

const FILTERS = [
  { key: "tous", label: "Tous", test: () => true },
  { key: "gagnes", label: "Gagnés", test: (c: Call) => c.outcome === "won" },
  { key: "perdus", label: "Perdus", test: (c: Call) => c.outcome === "lost" },
  { key: "incertains", label: "Incertains", test: (c: Call) => c.outcome === "uncertain" },
] as const;

function weekLabel(iso: string) {
  const d = new Date(iso);
  const now = new Date();
  const monday = (x: Date) => {
    const y = new Date(x.toDateString());
    y.setDate(y.getDate() - ((y.getDay() + 6) % 7));
    return y.getTime();
  };
  const diff = Math.round((monday(now) - monday(d)) / (7 * 86400000));
  return diff === 0 ? "Cette semaine" : diff === 1 ? "La semaine dernière" : `Il y a ${diff} semaines`;
}

export default async function Calls({ searchParams }: { searchParams: Promise<{ f?: string; q?: string }> }) {
  const { f = "tous", q = "" } = await searchParams;
  const v = (await getViewer())!;
  const all = await listCalls(v.workspace.id);
  const filter = FILTERS.find((x) => x.key === f) ?? FILTERS[0];
  const needle = q.trim().toLowerCase();
  const calls = all
    .filter(filter.test)
    .filter((c) => !needle || [c.title, c.prospect_name, c.prospect_company].some((s) => s?.toLowerCase().includes(needle)));

  const groups = new Map<string, Call[]>();
  for (const c of calls) groups.set(weekLabel(c.started_at), [...(groups.get(weekLabel(c.started_at)) ?? []), c]);

  return (
    <>
      <PageHeader title="Appels" subtitle={`${all.length} appel${all.length > 1 ? "s" : ""}`}>
        <Link href="/appels/nouveau" className="btn btn-primary">Nouvel appel</Link>
      </PageHeader>

      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <div className="flex max-w-full gap-1 overflow-x-auto rounded-full border border-line bg-white p-1 whitespace-nowrap">
          {FILTERS.map((x) => (
            <Link
              key={x.key}
              href={`/appels?f=${x.key}${q ? `&q=${encodeURIComponent(q)}` : ""}`}
              className={`rounded-full px-3 py-1.5 text-sm font-medium ${x.key === filter.key ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}
            >
              {x.label} <span className="opacity-70">{all.filter(x.test).length}</span>
            </Link>
          ))}
        </div>
        <form className="w-full sm:w-72">
          <input type="hidden" name="f" value={filter.key} />
          <input name="q" defaultValue={q} placeholder="Rechercher un prospect, une entreprise…" className="input" />
        </form>
      </div>

      {all.some((c) => c.status !== "ready" && c.status !== "failed") && <AutoRefresh every={10000} />}
      <div className="card overflow-hidden">
        <div className="hidden grid-cols-[2fr_1.5fr_1fr_1fr] gap-4 border-b border-line bg-softer px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted md:grid">
          <span>Appel</span><span>Prospect</span><span>Date</span><span>Issue</span>
        </div>
        {calls.length === 0 && <p className="p-8 text-center text-sm text-muted">Aucun appel ne correspond.</p>}
        {[...groups].map(([label, cs]) => (
          <div key={label}>
            <div className="border-b border-line px-5 py-2 text-xs font-semibold text-muted">{label} · {cs.length} appel{cs.length > 1 ? "s" : ""}</div>
            {cs.map((c) => (
              <Link
                key={c.id}
                href={`/appels/${c.id}`}
                className="grid grid-cols-1 gap-1 border-b border-line px-5 py-3.5 last:border-0 hover:bg-softer md:grid-cols-[2fr_1.5fr_1fr_1fr] md:items-center md:gap-4"
              >
                <div className="font-semibold">
                  {c.title} {c.is_example && <span className="chip ml-1 bg-soft text-muted">Exemple</span>}
                  {c.call_type && <span className={`chip ml-1 ${isSalesCall(c) ? "bg-good-bg text-good" : "bg-soft text-ink-2"}`}>{c.call_type}</span>}
                </div>
                <div className="text-sm">
                  {callName(c)}
                  {c.prospect_company && <div className="text-xs text-muted">{c.prospect_company}</div>}
                </div>
                <div className="text-sm text-ink-2">
                  {relativeDay(c.started_at)}
                  <div className="text-xs text-muted">{fmtDuration(c.duration_sec)}</div>
                </div>
                <div className="flex flex-col items-start gap-1">
                  <OutcomeBadge call={c} />
                  {c.verdict && <span className="text-xs text-muted">{VERDICT_LABEL[c.verdict]}</span>}
                </div>
              </Link>
            ))}
          </div>
        ))}
      </div>
    </>
  );
}
