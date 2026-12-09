import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { getCampaign } from "@/lib/whatsapp/data";
import { STATUS_BY_KEY } from "@/lib/prospects/taxonomy";
import { VAR_FIELDS, fillTemplate, formatWaId } from "@/lib/whatsapp/util";
import { WaTabs } from "@/components/whatsapp/WaTabs";
import { CampaignActions } from "@/components/whatsapp/CampaignClient";
import { fmtDate, relativeDay } from "@/lib/format";
import { AutoRefresh } from "../../../appels/[id]/AutoRefresh";
import { CAMPAIGN_STATUS } from "@/lib/whatsapp/labels";

export const dynamic = "force-dynamic";
// « Lancer » et « Reprendre » poursuivent les envois en arrière-plan après la réponse.
export const maxDuration = 300;

const RECIPIENT: Record<string, { label: string; tone: string }> = {
  pending: { label: "À envoyer", tone: "bg-softer text-muted" },
  sent: { label: "Envoyé", tone: "bg-soft text-ink-2" },
  delivered: { label: "Distribué", tone: "bg-soft text-cta" },
  read: { label: "Lu", tone: "bg-soft text-deep" },
  replied: { label: "A répondu", tone: "bg-good-bg text-good" },
  failed: { label: "Échec", tone: "bg-bad-bg text-bad" },
  skipped: { label: "Ignoré", tone: "bg-softer text-muted" },
};

export default async function WaCampaign({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  await getViewer();
  const data = await getCampaign(id);
  if (!data) notFound();
  const { campaign: c, recipients } = data;
  const st = CAMPAIGN_STATUS[c.status];
  const a = c.audience;
  const fieldLabel = (f: { field: string; text?: string }) => (f.field === "texte" ? `« ${f.text ?? ""} »` : (VAR_FIELDS.find((x) => x.key === f.field)?.label ?? f.field));
  const stats = [
    { label: "Destinataires", value: c.total },
    { label: "Envoyés", value: c.sent },
    { label: "Distribués", value: c.delivered },
    { label: "Lus", value: c.read },
    { label: "Réponses", value: c.replied },
    { label: "Échecs", value: c.failed },
  ];

  return (
    <>
      <PageHeader title={c.name} subtitle={<Link href="/whatsapp/campagnes" className="hover:text-cta">← Campagnes</Link>}>
        <span className={`chip ${st.tone}`}>{st.label}</span>
      </PageHeader>
      <WaTabs current="campagnes" />
      {c.status === "sending" && <AutoRefresh every={10000} />}

      <div className="space-y-5">
        <section className="card p-5">
          <div className="flex flex-wrap items-start justify-between gap-4">
            <div className="text-sm text-muted">
              {c.wa_numbers?.label} · modèle <span className="font-mono">{c.wa_templates?.name ?? "supprimé"}</span> · {c.daily_limit} envois max. par 24 h
              <div className="mt-1">
                {a.source === "maps" ? "Prospects - Maps" : "Prospects - Recrutement"}
                {a.statuses?.length ? ` · statuts : ${a.statuses.map((s) => STATUS_BY_KEY[s]?.label ?? s).join(", ")}` : " · tous statuts"}
                {a.country ? ` · ${a.country.toUpperCase()}` : ""}
                {a.exclude_days ? ` · hors échanges des ${a.exclude_days} derniers jours` : ""}
              </div>
              {c.variables.length > 0 && <div className="mt-1">Variables : {c.variables.map((v, i) => `{{${i + 1}}} ${fieldLabel(v)}`).join(" · ")}</div>}
              <div className="mt-1">
                Créée {fmtDate(c.created_at, { day: "numeric", month: "long" })}
                {c.started_at ? ` · lancée ${relativeDay(c.started_at).toLowerCase()}` : ""}
                {c.finished_at ? ` · terminée ${relativeDay(c.finished_at).toLowerCase()}` : ""}
              </div>
            </div>
            <CampaignActions id={c.id} status={c.status} />
          </div>
          {c.last_error && <p className="mt-3 rounded-xl bg-warn-bg p-3 text-sm text-warn">{c.last_error}</p>}
          {c.wa_templates?.body && <p className="mt-4 max-w-xl whitespace-pre-wrap rounded-xl bg-[#dcf8e6] p-3 text-sm">{fillTemplate(c.wa_templates.body, [])}</p>}
          {c.status === "draft" && <p className="mt-3 text-xs text-muted">Au lancement, la liste des destinataires est figée selon les critères ci-dessus (mobiles uniquement, hors désinscrits).</p>}
        </section>

        <section className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-6">
          {stats.map((s) => (
            <div key={s.label} className="card p-4">
              <div className="text-xs font-semibold uppercase tracking-wide text-muted">{s.label}</div>
              <div className="mt-1 text-2xl font-bold tabular-nums">{s.value.toLocaleString("fr-FR")}</div>
            </div>
          ))}
        </section>

        {recipients.length > 0 && (
          <section className="card overflow-x-auto">
            <table className="w-full min-w-[640px] text-sm">
              <thead>
                <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                  <th className="px-4 py-3">Destinataire</th>
                  <th className="px-3 py-3">Statut</th>
                  <th className="px-3 py-3">Envoi</th>
                  <th className="px-3 py-3">Détail</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-line">
                {recipients.map((r) => {
                  const rs = RECIPIENT[r.status] ?? { label: r.status, tone: "bg-softer text-muted" };
                  return (
                    <tr key={r.id}>
                      <td className="px-4 py-2.5">
                        {r.prospect_source === "recrutement" && r.prospect_id ? <Link href={`/prospects/${r.prospect_id}`} className="font-medium hover:text-cta">{r.name}</Link> : <span className="font-medium">{r.name}</span>}
                        <div className="text-xs text-muted">{formatWaId(r.wa_id)}</div>
                      </td>
                      <td className="px-3 py-2.5"><span className={`chip ${rs.tone}`}>{rs.label}</span></td>
                      <td className="px-3 py-2.5 text-xs text-muted">{r.sent_at ? relativeDay(r.sent_at) : "—"}</td>
                      <td className="max-w-xs px-3 py-2.5 text-xs text-bad">{r.error}</td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
            {recipients.length >= 1000 && <p className="px-4 py-3 text-xs text-muted">1 000 premiers destinataires affichés.</p>}
          </section>
        )}
      </div>
    </>
  );
}
