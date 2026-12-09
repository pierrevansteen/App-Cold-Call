import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { getWaStats } from "@/lib/whatsapp/analytics";
import { SectionTabs } from "./ProspectionAnalytics";

const PERIODS = [7, 30, 90] as const;

function fmtDelay(min: number | null) {
  if (min == null) return "—";
  if (min < 1) return "< 1 min";
  if (min < 60) return `${Math.round(min)} min`;
  if (min < 48 * 60) return `${Math.round(min / 60)} h`;
  return `${Math.round(min / 1440)} j`;
}
const pct = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "—");

export async function WhatsappAnalytics({ sp }: { sp: { jours?: string } }) {
  const days = PERIODS.find((p) => String(p) === sp.jours) ?? 30;
  const v = (await getViewer())!;
  const s = await getWaStats(v.workspace.id, days);
  const share = s ? [
    { label: "Commerciaux", value: s.outbound.human, cls: "bg-cta" },
    { label: "Agent IA", value: s.outbound.ai, cls: "bg-[#6a4ce2]" },
    { label: "Automatisations", value: s.outbound.automation, cls: "bg-cyan" },
    { label: "Campagnes", value: s.outbound.campaign, cls: "bg-[#1faa59]" },
  ] : [];

  return (
    <>
      <PageHeader title="Analytics" />
      <SectionTabs current="whatsapp" />
      <div className="mb-5 flex gap-1 rounded-full border border-line bg-white p-1 text-sm w-fit" role="group" aria-label="Période">
        {PERIODS.map((p) => (
          <Link key={p} href={`/analytics?section=whatsapp&jours=${p}`} className={`rounded-full px-3 py-1 font-medium ${p === days ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}>
            {p} jours
          </Link>
        ))}
      </div>
      {!s ? (
        <section className="card p-8 text-center text-sm text-muted">Indisponible en mode démo.</section>
      ) : !s.conversations && !s.outbound.total ? (
        <section className="card p-8 text-center">
          <h2 className="text-lg font-bold">Pas encore d&apos;activité WhatsApp</h2>
          <p className="mt-2 text-sm text-muted">Connectez un numéro WhatsApp Business dans <Link href="/reglages/whatsapp" className="text-cta hover:underline">Réglages › WhatsApp</Link> : les chiffres apparaîtront ici.</p>
        </section>
      ) : (
        <div className="space-y-5">
          <section className="grid grid-cols-2 gap-3 lg:grid-cols-4">
            <Tile label="Conversations actives" value={s.conversations} hint={`${s.newConversations} nouvelles`} />
            <Tile label="Messages reçus" value={s.inbound} />
            <Tile label="Messages envoyés" value={s.outbound.total} hint={s.failed ? `${s.failed} échecs` : undefined} />
            <Tile label="Délai de réponse médian" value={fmtDelay(s.medianFirstResponseMin)} hint={s.answeredWithin1h != null ? `${Math.round(s.answeredWithin1h * 100)} % en moins d'1 h` : undefined} />
          </section>

          <section className="card p-6">
            <h2 className="font-bold">Qui répond ?</h2>
            <div className="mt-4 flex h-3 overflow-hidden rounded-full bg-soft">
              {share.map((x) => x.value > 0 && <div key={x.label} className={x.cls} style={{ width: `${(x.value / Math.max(1, s.outbound.total)) * 100}%` }} title={`${x.label} : ${x.value}`} />)}
            </div>
            <ul className="mt-3 flex flex-wrap gap-x-5 gap-y-1 text-sm">
              {share.map((x) => (
                <li key={x.label} className="flex items-center gap-1.5"><span className={`h-2.5 w-2.5 rounded-full ${x.cls}`} /> {x.label} <b>{x.value}</b> <span className="text-muted">({pct(x.value, s.outbound.total)})</span></li>
              ))}
            </ul>
          </section>

          <div className="grid gap-5 lg:grid-cols-2">
            <section className="card p-6">
              <h2 className="font-bold">Agent IA</h2>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <Stat label="Réponses automatiques" value={s.ai.replies} />
                <Stat label="Passages à un humain" value={s.ai.handoffs} />
                <Stat label="Suggestions aux commerciaux" value={s.ai.drafts} />
                <Stat label="Taux de passage à un humain" value={pct(s.ai.handoffs, s.ai.replies + s.ai.handoffs)} />
              </dl>
              <p className="mt-3 text-xs text-muted">{s.ai.tokens.toLocaleString("fr-FR")} jetons consommés sur la période (Claude).</p>
            </section>
            <section className="card p-6">
              <h2 className="font-bold">Campagnes</h2>
              <dl className="mt-3 grid grid-cols-2 gap-3 text-sm">
                <Stat label="Envoyés" value={s.campaigns.sent} />
                <Stat label="Taux de lecture" value={pct(s.campaigns.read, s.campaigns.sent)} />
                <Stat label="Taux de réponse" value={pct(s.campaigns.replied, s.campaigns.sent)} />
                <Stat label="Désinscriptions (STOP)" value={s.optouts} />
              </dl>
              <Link href="/whatsapp/campagnes" className="mt-3 inline-block text-xs text-cta hover:underline">Voir les campagnes</Link>
            </section>
          </div>
        </div>
      )}
    </>
  );
}

function Tile({ label, value, hint }: { label: string; value: number | string; hint?: string }) {
  return (
    <div className="card p-4">
      <div className="text-xs font-semibold uppercase tracking-wide text-muted">{label}</div>
      <div className="mt-1 text-2xl font-bold tabular-nums">{typeof value === "number" ? value.toLocaleString("fr-FR") : value}</div>
      {hint && <div className="text-xs text-muted">{hint}</div>}
    </div>
  );
}

function Stat({ label, value }: { label: string; value: number | string }) {
  return (
    <div className="rounded-xl bg-softer p-3">
      <dt className="text-xs text-muted">{label}</dt>
      <dd className="text-lg font-bold tabular-nums">{typeof value === "number" ? value.toLocaleString("fr-FR") : value}</dd>
    </div>
  );
}
