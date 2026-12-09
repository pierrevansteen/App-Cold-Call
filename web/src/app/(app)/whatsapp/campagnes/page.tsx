import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { listCampaigns, listNumbers } from "@/lib/whatsapp/data";
import { WaEmpty, WaTabs } from "@/components/whatsapp/WaTabs";
import { fmtDate } from "@/lib/format";
import { CAMPAIGN_STATUS } from "@/lib/whatsapp/labels";

export const dynamic = "force-dynamic";

const rate = (a: number, b: number) => (b ? `${Math.round((a / b) * 100)} %` : "—");

export default async function WaCampaigns() {
  const v = (await getViewer())!;
  const numbers = await listNumbers(v.workspace.id);
  const campaigns = numbers.length ? await listCampaigns(v.workspace.id) : [];
  return (
    <>
      <PageHeader title="WhatsApp" subtitle="Campagnes : un modèle validé envoyé à une sélection de prospects">
        {numbers.length > 0 && <Link href="/whatsapp/campagnes/nouvelle" className="btn btn-primary h-9 py-0">Nouvelle campagne</Link>}
      </PageHeader>
      <WaTabs current="campagnes" />
      {!numbers.length ? (
        <WaEmpty admin={v.role !== "member"} />
      ) : !campaigns.length ? (
        <section className="card p-8 text-center">
          <h2 className="text-lg font-bold">Aucune campagne</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
            Choisissez un modèle approuvé et une sélection de prospects (une liste Maps, des statuts…). Les réponses arrivent dans les conversations, et l&apos;agent IA peut y répondre.
          </p>
          <Link href="/whatsapp/campagnes/nouvelle" className="btn btn-primary mt-5">Créer une campagne</Link>
        </section>
      ) : (
        <section className="card overflow-x-auto">
          <table className="w-full min-w-[720px] text-sm">
            <thead>
              <tr className="border-b border-line text-left text-xs uppercase tracking-wide text-muted">
                <th className="px-4 py-3">Campagne</th>
                <th className="px-3 py-3">Statut</th>
                <th className="px-3 py-3 text-right">Envoyés</th>
                <th className="px-3 py-3 text-right">Lus</th>
                <th className="px-3 py-3 text-right">Réponses</th>
                <th className="px-3 py-3 text-right">Échecs</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-line">
              {campaigns.map((c) => {
                const st = CAMPAIGN_STATUS[c.status];
                return (
                  <tr key={c.id} className="hover:bg-softer">
                    <td className="px-4 py-3">
                      <Link href={`/whatsapp/campagnes/${c.id}`} className="font-semibold hover:text-cta">{c.name}</Link>
                      <div className="text-xs text-muted">
                        {c.wa_numbers?.label} · {c.wa_templates?.name ?? "modèle supprimé"} · {fmtDate(c.created_at, { day: "numeric", month: "short", year: "numeric" })}
                      </div>
                    </td>
                    <td className="px-3 py-3"><span className={`chip ${st.tone}`}>{st.label}</span></td>
                    <td className="px-3 py-3 text-right tabular-nums">{c.sent} / {c.total}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{rate(c.read, c.sent)}</td>
                    <td className="px-3 py-3 text-right tabular-nums">{c.replied} <span className="text-xs text-muted">({rate(c.replied, c.sent)})</span></td>
                    <td className="px-3 py-3 text-right tabular-nums">{c.failed}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </section>
      )}
    </>
  );
}
