import "server-only";
import { isDemo, supabaseServer } from "../supabase/server";
import { STATUSES } from "./taxonomy";

export type Period = "jour" | "semaine" | "mois";
export type ProspectSource = "tous" | "recrutement" | "maps";

/** Étapes du tunnel, dans l'ordre de progression ; « Perdu » et « Écarté » sont des sorties, affichées à part. */
export const FUNNEL = ["new", "todo", "contacted", "follow_up", "in_progress", "meeting", "won"] as const;
export const EXITS = ["lost", "ignored"] as const;

/**
 * Séries du graphique « changements de statut » : statuts suivis individuellement (ordre d'empilement fixe),
 * le reste regroupé dans « Autres ». Couleurs : palette catégorielle validée (ordre fixe, jamais recyclé).
 */
export const CHANGE_SERIES = [
  { key: "contacted", label: "Contacté", color: "#257de0" },
  { key: "follow_up", label: "À relancer", color: "#f47230" },
  { key: "in_progress", label: "En discussion", color: "#00b894" },
  { key: "meeting", label: "Démo", color: "#f2a600" },
  { key: "won", label: "Client", color: "#008a17" },
  { key: "lost", label: "Perdu", color: "#ee7fac" },
  { key: "other", label: "Autres (Nouveau, À contacter, Écarté)", color: "#6a4ce2" },
] as const;
const seriesOf = (status: string) => (CHANGE_SERIES.some((s) => s.key === status) ? status : "other");

const LABEL = Object.fromEntries(STATUSES.map((s) => [s.key, s.label])) as Record<string, string>;

export interface ProspectionStats {
  total: number;
  funnel: { key: string; label: string; count: number }[];
  exits: { key: string; label: string; count: number }[];
  buckets: { key: string; label: string; counts: Record<string, number>; total: number }[];
  changes: number;
  historySince: string | null;
}

/** Début de période (jour, lundi de la semaine, 1er du mois), en heure de Bruxelles approximée par UTC. */
function bucketStart(d: Date, period: Period) {
  const x = new Date(Date.UTC(d.getUTCFullYear(), d.getUTCMonth(), d.getUTCDate()));
  if (period === "semaine") x.setUTCDate(x.getUTCDate() - ((x.getUTCDay() + 6) % 7));
  if (period === "mois") x.setUTCDate(1);
  return x;
}

function bucketList(period: Period) {
  const n = period === "jour" ? 30 : period === "semaine" ? 12 : 12;
  const out: Date[] = [];
  let cur = bucketStart(new Date(), period);
  for (let i = 0; i < n; i++) {
    out.unshift(cur);
    cur = new Date(cur);
    if (period === "jour") cur.setUTCDate(cur.getUTCDate() - 1);
    else if (period === "semaine") cur.setUTCDate(cur.getUTCDate() - 7);
    else cur.setUTCMonth(cur.getUTCMonth() - 1);
  }
  return out;
}

const fmt = (d: Date, period: Period) =>
  period === "mois"
    ? d.toLocaleDateString("fr-BE", { month: "short", year: "2-digit", timeZone: "UTC" })
    : d.toLocaleDateString("fr-BE", { day: "numeric", month: "short", timeZone: "UTC" });

export async function getProspectionStats(wsId: string, opts: { period: Period; source: ProspectSource }): Promise<ProspectionStats> {
  const empty: ProspectionStats = { total: 0, funnel: [], exits: [], buckets: [], changes: 0, historySince: null };
  if (isDemo) return empty;
  const sb = await supabaseServer();
  const tables = opts.source === "tous" ? ["prospect_companies", "maps_prospects"] : [opts.source === "maps" ? "maps_prospects" : "prospect_companies"];

  // 1. Nombre de prospects dans chaque statut (instantané)
  const counts: Record<string, number> = {};
  await Promise.all(
    STATUSES.flatMap((s) =>
      tables.map(async (t) => {
        const { count } = await sb.from(t).select("id", { count: "exact", head: true }).eq("workspace_id", wsId).eq("status", s.key);
        counts[s.key] = (counts[s.key] ?? 0) + (count ?? 0);
      }),
    ),
  );
  const total = Object.values(counts).reduce((a, b) => a + b, 0);

  // 2. Changements de statut par période
  const buckets = bucketList(opts.period);
  let q = sb.from("prospect_status_events").select("to_status,changed_at").eq("workspace_id", wsId).gte("changed_at", buckets[0].toISOString()).limit(20000);
  if (opts.source !== "tous") q = q.eq("source", opts.source);
  const [{ data: events }, { data: first }] = await Promise.all([
    q,
    sb.from("prospect_status_events").select("changed_at").eq("workspace_id", wsId).order("changed_at").limit(1).maybeSingle(),
  ]);
  const byKey = new Map(buckets.map((d) => [d.toISOString(), { key: d.toISOString(), label: fmt(d, opts.period), counts: {} as Record<string, number>, total: 0 }]));
  for (const e of events ?? []) {
    const b = byKey.get(bucketStart(new Date(e.changed_at as string), opts.period).toISOString());
    if (!b) continue;
    const s = seriesOf(e.to_status as string);
    b.counts[s] = (b.counts[s] ?? 0) + 1;
    b.total++;
  }

  return {
    total,
    funnel: FUNNEL.map((k) => ({ key: k, label: LABEL[k], count: counts[k] ?? 0 })),
    exits: EXITS.map((k) => ({ key: k, label: LABEL[k], count: counts[k] ?? 0 })),
    buckets: [...byKey.values()],
    changes: events?.length ?? 0,
    historySince: (first?.changed_at as string | undefined) ?? null,
  };
}
