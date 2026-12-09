import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { listNumbers, listTemplates } from "@/lib/whatsapp/data";
import { listMapsLists } from "@/lib/prospects/maps/data";
import { STATUSES } from "@/lib/prospects/taxonomy";
import { CONTACT_COUNTRIES } from "@/lib/prospects/maps/origins";
import { WaEmpty, WaTabs } from "@/components/whatsapp/WaTabs";
import { CampaignForm } from "@/components/whatsapp/CampaignClient";

export const dynamic = "force-dynamic";

export default async function NewWaCampaign() {
  const v = (await getViewer())!;
  const numbers = await listNumbers(v.workspace.id);
  const [templates, lists] = numbers.length ? await Promise.all([listTemplates(v.workspace.id, { approvedOnly: true }), listMapsLists(v.workspace.id)]) : [[], []];
  return (
    <>
      <PageHeader title="Nouvelle campagne WhatsApp" subtitle={<Link href="/whatsapp/campagnes" className="hover:text-cta">← Campagnes</Link>} />
      <WaTabs current="campagnes" />
      {!numbers.length ? (
        <WaEmpty admin={v.role !== "member"} />
      ) : !templates.length ? (
        <section className="card p-8 text-center">
          <h2 className="text-lg font-bold">Il faut d&apos;abord un modèle approuvé</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted">WhatsApp n&apos;autorise que des modèles validés par Meta pour écrire à des prospects qui ne vous ont pas écrit.</p>
          <Link href="/whatsapp/modeles" className="btn btn-primary mt-5">Créer ou synchroniser un modèle</Link>
        </section>
      ) : (
        <div className="max-w-3xl">
          <CampaignForm
            numbers={numbers.filter((n) => n.status !== "disabled").map((n) => ({ id: n.id, label: n.label, waba_id: n.waba_id, country: n.country }))}
            templates={templates.map((t) => ({ id: t.id, name: t.name, language: t.language, body: t.body ?? "", var_count: t.var_count, waba_id: t.waba_id }))}
            lists={lists.map((l) => ({ key: l.id, label: l.name }))}
            statuses={STATUSES.map((s) => ({ key: s.key, label: s.label }))}
            countries={CONTACT_COUNTRIES}
          />
        </div>
      )}
    </>
  );
}
