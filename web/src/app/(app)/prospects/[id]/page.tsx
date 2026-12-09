import Link from "next/link";
import { MessageComposer } from "@/components/MessageComposer";
import { bestContact } from "@/lib/prospects/best-contact";
import { NotesPanel } from "@/components/ProspectStatus";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { getViewer, listMembers } from "@/lib/data";
import { getSourceKeys } from "@/lib/prospects/sources";
import { getProspect } from "@/lib/prospects/data";
import { ROLE_BY_KEY } from "@/lib/prospects/roles";
import { ACTIVITY_LABEL, COUNTRY_LABEL, INDUSTRIES, INDUSTRY_LABEL, LANGUAGE_LABEL, SIZES, SIZE_LABEL, SOURCE_LABEL } from "@/lib/prospects/taxonomy";
import { updateCompany } from "@/app/prospects-actions";
import { odooBaseUrl, odooRecordUrl } from "@/lib/integrations/odoo";
import { fmtDate, fmtHour } from "@/lib/format";
import { ActivityForm, Contacts, DeleteActivity, OdooButton, StatusSelect } from "./ProspectClient";
import { ProspectConversations } from "@/components/whatsapp/ProspectConversations";

export const dynamic = "force-dynamic";

export default async function Prospect({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const v = (await getViewer())!;
  const p = await getProspect(id);
  if (!p || p.company.workspace_id !== v.workspace.id) notFound();
  const { company: c, offers, contacts, activities } = p;
  const best = bestContact(contacts, c.country);
  const [keys, members, odooUrl] = await Promise.all([getSourceKeys(v.workspace.id), listMembers(v.workspace.id), odooBaseUrl(v.workspace.id)]);
  const lushaOn = !!keys.lusha;
  const who = Object.fromEntries(members.map((m) => [m.user_id, m.full_name || m.email]));
  const contactName = Object.fromEntries(contacts.map((x) => [x.id, x.full_name]));
  const odooLink = odooUrl && (c.odoo_lead_id || c.odoo_partner_id) ? odooRecordUrl(odooUrl, c.odoo_lead_id ? "crm.lead" : "res.partner", (c.odoo_lead_id ?? c.odoo_partner_id)!) : null;
  const roles = [...new Set(offers.flatMap((o) => o.flugia_roles))];

  return (
    <>
      <PageHeader title={c.name} subtitle={<Link href="/prospects" className="hover:text-cta">← Prospects - Recrutement</Link>}>
        <StatusSelect id={c.id} status={c.status} />
        <MessageComposer source="recrutement" prospectId={c.id} contactId={best?.id} prospectName={best ? `${best.name} (${c.name})` : c.name} phone={best?.phone} email={best?.email} country={c.country} whatsapp={v.whatsapp} waApi={v.wa.enabled} />
        {odooUrl && <OdooButton companyId={c.id} synced={!!c.odoo_synced_at} link={odooLink} />}
      </PageHeader>

      <div className="grid gap-5 lg:grid-cols-[1.4fr_1fr]">
        <div className="space-y-5">
          <section className="card p-5">
            <div className="flex flex-wrap gap-1">
              {c.industry && <span className="chip bg-soft text-ink-2">{INDUSTRY_LABEL[c.industry]}</span>}
              {c.size && <span className="chip bg-soft text-ink-2">{SIZE_LABEL[c.size]}</span>}
              {c.country && <span className="chip bg-softer text-muted">{COUNTRY_LABEL[c.country] ?? c.country}</span>}
              {c.city && <span className="chip bg-softer text-muted">{c.city}</span>}
              {c.is_agency && <span className="chip bg-warn-bg text-warn">Cabinet / intérim</span>}
              {c.website && <a href={c.website} target="_blank" rel="noreferrer" className="chip bg-softer text-cta">{c.domain ?? "Site web"}</a>}
            </div>
            {c.industry_label && <p className="mt-2 text-xs text-muted">Activité déclarée : {c.industry_label}</p>}
            {roles.length > 0 && (
              <div className="mt-4 rounded-2xl bg-good-bg p-3 text-sm text-good">
                <b>Angle d&apos;approche :</b> ils recrutent sur {roles.map((r) => ROLE_BY_KEY[r]?.label.toLowerCase()).join(", ")}. Proposez {roles.map((r) => ROLE_BY_KEY[r]?.manager).join(", ")} : opérationnel tout de suite, sans recrutement.
              </div>
            )}
            <details className="mt-4">
              <summary className="cursor-pointer text-sm text-muted hover:text-cta">Corriger le site, la taille ou le secteur</summary>
              <form action={updateCompany.bind(null, c.id)} className="mt-3 grid gap-3 sm:grid-cols-3">
                <input name="website" defaultValue={c.website ?? ""} placeholder="https://site.com" className="input" />
                <select name="size" defaultValue={c.size ?? ""} className="input">
                  <option value="">Taille inconnue</option>
                  {SIZES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
                </select>
                <select name="industry" defaultValue={c.industry ?? ""} className="input">
                  <option value="">Secteur inconnu</option>
                  {INDUSTRIES.map((i) => <option key={i.key} value={i.key}>{i.label}</option>)}
                </select>
                <div className="sm:col-span-3"><button className="btn btn-ghost">Enregistrer</button></div>
              </form>
            </details>
          </section>

          <Contacts companyId={c.id} contacts={contacts} lushaOn={lushaOn} country={c.country} whatsapp={v.whatsapp} waApi={v.wa.enabled} />

          <section className="card p-5">
            <h2 className="font-bold">Offres d&apos;emploi ({offers.length})</h2>
            <ul className="mt-3 divide-y divide-line">
              {offers.map((o) => (
                <li key={o.id} className="py-3">
                  <div className="flex flex-wrap items-start justify-between gap-2">
                    <div className="font-semibold">{o.url ? <a href={o.url} target="_blank" rel="noreferrer" className="hover:text-cta">{o.title}</a> : o.title}</div>
                    <span className="text-xs text-muted">{fmtDate(o.published_at ?? o.created_at, { day: "numeric", month: "short", year: "numeric" })}</span>
                  </div>
                  <div className="mt-1 text-xs text-muted">
                    {[o.location, o.contract, o.language && LANGUAGE_LABEL[o.language], SOURCE_LABEL[o.source]].filter(Boolean).join(" · ")}
                  </div>
                  {o.description && (
                    <details className="mt-1">
                      <summary className="cursor-pointer text-xs text-cta">Description</summary>
                      <p className="mt-2 whitespace-pre-line text-sm text-ink-2">{o.description}</p>
                    </details>
                  )}
                </li>
              ))}
            </ul>
          </section>
        </div>

        <div className="space-y-5">
          <ProspectConversations wsId={v.workspace.id} source="recrutement" prospectId={c.id} />
          <section className="card p-5">
            <h2 className="mb-3 font-bold">Nouvelle action</h2>
            <ActivityForm companyId={c.id} contacts={contacts.map((x) => ({ id: x.id, full_name: x.full_name }))} />
          </section>
          <section className="card p-5">
            <h2 className="font-bold">Signaux d&apos;achat, objections et commentaires</h2>
            <p className="mt-0.5 text-xs text-muted">À ajouter à tout moment. Un signal d&apos;achat est demandé pour passer en « Démo », une objection pour « Perdu ».</p>
            <NotesPanel source="recrutement" id={c.id} />
          </section>
          <section className="card p-5">
            <h2 className="font-bold">Historique</h2>
            {activities.length === 0 ? (
              <p className="mt-3 text-sm text-muted">Aucun échange pour l&apos;instant.</p>
            ) : (
              <ol className="mt-3 space-y-4 border-l border-line pl-4">
                {activities.map((a) => (
                  <li key={a.id} className="relative">
                    <span className="absolute -left-[21px] top-1.5 h-2.5 w-2.5 rounded-full bg-cta" />
                    <div className="flex flex-wrap items-baseline justify-between gap-2">
                      <div className="text-sm font-semibold">
                        {ACTIVITY_LABEL[a.kind] ?? a.kind}
                        {a.contact_id && contactName[a.contact_id] && <span className="font-normal text-ink-2"> · {contactName[a.contact_id]}</span>}
                      </div>
                      <DeleteActivity id={a.id} companyId={c.id} />
                    </div>
                    <div className="text-xs text-muted">
                      {fmtDate(a.happened_at)} à {fmtHour(a.happened_at)}
                      {a.user_id && who[a.user_id] ? ` · ${who[a.user_id]}` : ""}
                      {a.odoo_synced_at ? " · envoyé dans Odoo" : ""}
                    </div>
                    {a.body && <p className="mt-1 whitespace-pre-line text-sm text-ink-2">{a.body}</p>}
                  </li>
                ))}
              </ol>
            )}
          </section>
        </div>
      </div>
    </>
  );
}
