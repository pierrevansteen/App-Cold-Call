import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { listOfferRows, listWatchlists, parsePresence, parsePhoneFilter, type OfferRow, type ProspectContact } from "@/lib/prospects/data";
import { Kanban } from "@/components/Kanban";
import { ContactActions, PhoneKindChip } from "@/components/ContactActions";
import { MessageComposer } from "@/components/MessageComposer";
import { bestContact } from "@/lib/prospects/best-contact";
import { phoneKind } from "@/lib/phone";
import { NotesButton } from "@/components/ProspectStatus";
import { ContactFilters, ViewToggle } from "@/components/ProspectFilters";
import { fallbackApproach } from "@/lib/prospects/approach";
import { STATUSES, STATUS_BY_KEY, SOURCE_LABEL } from "@/lib/prospects/taxonomy";
import { fmtDate, relativeDay } from "@/lib/format";
import { RefreshButton } from "./RefreshButton";
import { ApproachButton, StatusSelect } from "./RowActions";

export const dynamic = "force-dynamic";

type Search = { liste?: string; statut?: string; ordre?: string; q?: string; email?: string; tel?: string; vue?: string };

export default async function Prospects({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const v = (await getViewer())!;
  const lists = await listWatchlists(v.workspace.id);
  const listName = Object.fromEntries(lists.map((l) => [l.id, l.name]));
  const list = lists.find((l) => l.id === sp.liste);
  const status = STATUSES.some((s) => s.key === sp.statut) ? sp.statut : undefined;
  const order = sp.ordre === "asc" ? "asc" : "desc";
  const email = parsePresence(sp.email);
  const tel = parsePhoneFilter(sp.tel);
  const view = sp.vue === "kanban" ? "kanban" : "liste";
  const rows = lists.length ? await listOfferRows(v.workspace.id, { watchlistId: list?.id, status: view === "kanban" ? undefined : status, q: sp.q, order, email, tel }) : [];
  const lastRun = lists.map((l) => l.last_run_at).filter(Boolean).sort().at(-1) ?? null;
  const lastError = lists.find((l) => l.last_error)?.last_error;
  const filtered = !!(list || status || sp.q || email || tel);

  return (
    <>
      <PageHeader
        title="Prospects - Recrutement"
        subtitle={`Personnes à appeler dans les entreprises qui recrutent sur des postes que FLUGIA peut prendre en charge${lastRun ? ` · mis à jour ${relativeDay(lastRun).toLowerCase()}` : ""}`}
      >
        {lists.length > 0 && <ViewToggle base="/prospects" params={sp} view={view} />}
        {lists.length > 0 && (
          <form role="search" className="min-w-0 flex-1 sm:w-auto sm:flex-none">
            {status && <input type="hidden" name="statut" value={status} />}
            {list && <input type="hidden" name="liste" value={list.id} />}
            {order === "asc" && <input type="hidden" name="ordre" value="asc" />}
            {email && <input type="hidden" name="email" value={email} />}
            {tel && <input type="hidden" name="tel" value={tel} />}
            {view === "kanban" && <input type="hidden" name="vue" value="kanban" />}
            <input name="q" type="search" defaultValue={sp.q ?? ""} placeholder="Entreprise, poste ou contact…" aria-label="Rechercher" className="input h-9 w-full rounded-full py-0 sm:w-64" />
          </form>
        )}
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
          <h2 className="text-lg font-bold">Aucune liste de prospection</h2>
          <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
            Créez une liste dans les réglages : postes que FLUGIA peut remplacer, pays, secteurs, taille d&apos;entreprise et langue.
            Chaque matin, les personnes à appeler dans les entreprises qui recrutent apparaissent ici.
          </p>
          <Link href="/reglages/listes?nouvelle=1" className="btn btn-primary mt-5">Créer une liste dans Réglages</Link>
        </section>
      ) : (
        <>
          {/* Résultats et réinitialisation au-dessus des filtres, alignés à droite sur « Filtrer » */}
          <div className="mb-4 w-fit max-w-full">
            <div className="mb-1.5 flex items-center justify-end gap-3 text-sm text-muted">
              {filtered && <Link href={view === "kanban" ? "/prospects?vue=kanban" : "/prospects"} className="hover:text-cta">Réinitialiser</Link>}
              <span>{rows.length} offre{rows.length > 1 ? "s" : ""}{sp.q ? ` pour « ${sp.q} »` : ""}</span>
            </div>
            <form className="flex flex-wrap items-center gap-2">
              {sp.q && <input type="hidden" name="q" value={sp.q} />}
              {view === "kanban" && <input type="hidden" name="vue" value="kanban" />}
              {view === "liste" && <select name="statut" defaultValue={status ?? ""} className="input h-9 w-auto shrink-0 py-0 pl-3 pr-8 text-sm" aria-label="Statut">
                <option value="">Tous les statuts</option>
                {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>}
              <select name="liste" defaultValue={list?.id ?? ""} className="input h-9 w-auto max-w-60 shrink-0 py-0 pl-3 pr-8 text-sm" aria-label="Liste">
                <option value="">Toutes les listes</option>
                {lists.map((l) => <option key={l.id} value={l.id}>{l.name}{l.active ? "" : " (en pause)"}</option>)}
              </select>
              <select name="ordre" defaultValue={order} className="input h-9 w-auto shrink-0 py-0 pl-3 pr-8 text-sm" aria-label="Tri">
                <option value="desc">Récentes d&apos;abord</option>
                <option value="asc">Anciennes d&apos;abord</option>
              </select>
              <ContactFilters email={email} tel={tel} />
              <button className="btn btn-ghost h-9 shrink-0 py-0">Filtrer</button>
            </form>
          </div>

          {view === "kanban" ? (
            <RecruitmentKanban rows={rows} listName={listName} whatsapp={v.whatsapp} waApi={v.wa.enabled} />
          ) : (

          <div className="card overflow-hidden">
            <div className="hidden grid-cols-[1.4fr_1.6fr_1.2fr_0.8fr_0.8fr_16px] gap-4 border-b border-line bg-softer px-5 py-2.5 text-xs font-semibold uppercase tracking-wide text-muted md:grid">
              <span>Société qui recrute</span><span>Poste</span><span>Liste</span><span>Publiée le</span><span>Statut</span><span />
            </div>
            {rows.length === 0 && <p className="p-8 text-center text-sm text-muted">Aucun prospect ne correspond à ces filtres.</p>}
            {rows.map(({ offer: o, company: c, contacts }) => {
              const st = STATUS_BY_KEY[c.status];
              const names = o.watchlist_ids.map((id) => listName[id]).filter(Boolean);
              return (
                <details key={o.id} className="group border-b border-line last:border-0">
                  <summary className="grid cursor-pointer list-none grid-cols-1 gap-1.5 px-5 py-3.5 hover:bg-softer md:grid-cols-[1.4fr_1.6fr_1.2fr_0.8fr_0.8fr_16px] md:items-center md:gap-4 [&::-webkit-details-marker]:hidden">
                    <div className="min-w-0">
                      <div className="truncate font-semibold">{c.name}</div>
                      <div className="text-xs text-muted">{contacts.length ? `${contacts.length} contact${contacts.length > 1 ? "s" : ""}` : "Contact à trouver"}</div>
                    </div>
                    <div className="min-w-0 truncate text-sm text-ink-2">{o.title}{o.location ? <span className="text-xs text-muted"> · {o.location}</span> : null}</div>
                    <div className="flex min-w-0 flex-wrap gap-1">
                      {names.length ? names.map((n) => <span key={n} className="chip truncate bg-soft text-ink-2">{n}</span>) : <span className="text-xs text-muted">—</span>}
                    </div>
                    <div className="text-sm text-ink-2">{fmtDate(o.published_at ?? o.created_at, { day: "numeric", month: "short", year: "numeric" })}</div>
                    <div><span className={`chip ${st?.tone ?? "bg-soft"}`}>{st?.label ?? c.status}</span></div>
                    <span className="hidden text-muted transition group-open:rotate-90 md:block" aria-hidden>›</span>
                  </summary>

                  <div className="space-y-4 border-t border-line bg-softer px-5 py-4">
                    <div>
                      <div className="label mb-2">Personnes de contact à appeler</div>
                      {contacts.length ? (
                        <div className="overflow-x-auto rounded-xl border border-line bg-white">
                          <table className="w-full min-w-[640px] text-sm">
                            <thead className="text-left text-xs uppercase tracking-wide text-muted">
                              <tr className="border-b border-line">
                                <th className="px-3 py-2 font-semibold">Nom</th>
                                <th className="px-3 py-2 font-semibold">Fonction</th>
                                <th className="px-3 py-2 font-semibold">Téléphone</th>
                                <th className="px-3 py-2 font-semibold">Email</th>
                                <th className="px-3 py-2 font-semibold">LinkedIn</th>
                              </tr>
                            </thead>
                            <tbody>{contacts.map((ct) => <ContactRow key={ct.id} c={ct} companyId={c.id} country={c.country ?? o.country} whatsapp={v.whatsapp} waApi={v.wa.enabled} />)}</tbody>
                          </table>
                        </div>
                      ) : (
                        <p className="text-sm text-muted">
                          Aucun contact pour l&apos;instant. <Link href={`/prospects/${c.id}`} className="text-cta underline">Chercher les recruteurs sur la fiche</Link>
                        </p>
                      )}
                    </div>

                    <dl className="grid gap-3 text-sm md:grid-cols-[160px_1fr]">
                      <dt className="text-muted">Intitulé du poste</dt>
                      <dd className="font-medium">{o.title}{o.contract ? <span className="text-muted"> · {o.contract}</span> : null}</dd>
                      <dt className="text-muted">Liste</dt>
                      <dd>{names.join(", ") || "—"}</dd>
                      <dt className="text-muted">Approche suggérée</dt>
                      <dd>
                        {o.approach ? (
                          <p className="rounded-xl border border-line bg-white p-3 leading-relaxed">{o.approach}</p>
                        ) : (
                          <div className="space-y-2">
                            <p className="rounded-xl border border-dashed border-line bg-white p-3 leading-relaxed text-ink-2">{fallbackApproach(o.title, o.flugia_roles)}</p>
                            {!isDemo && <ApproachButton offerId={o.id} />}
                          </div>
                        )}
                      </dd>
                      <dt className="text-muted">Offre complète</dt>
                      <dd>
                        {o.url ? (
                          <a href={o.url} target="_blank" rel="noopener noreferrer" className="text-cta underline">
                            Voir l&apos;offre sur {SOURCE_LABEL[o.source]} ↗
                          </a>
                        ) : (
                          <span className="text-muted">Lien non fourni par la source</span>
                        )}
                      </dd>
                    </dl>

                    <div className="flex flex-wrap items-center gap-3 border-t border-line pt-3">
                      {!isDemo && <StatusSelect companyId={c.id} status={c.status} />}
                      {!isDemo && <NotesButton source="recrutement" id={c.id} name={c.name} className="btn btn-ghost" />}
                      {!isDemo && <CompanyComposer companyId={c.id} name={c.name} contacts={contacts} country={c.country ?? o.country} whatsapp={v.whatsapp} waApi={v.wa.enabled} />}
                      <Link href={`/prospects/${c.id}`} className="btn btn-ghost">Fiche entreprise et historique</Link>
                    </div>
                  </div>
                </details>
              );
            })}
          </div>
          )}
        </>
      )}
    </>
  );
}

/** Kanban Recrutement : une carte par entreprise (le statut est porté par l'entreprise), avec ses offres et ses contacts. */
function RecruitmentKanban({ rows, listName, whatsapp, waApi }: { rows: OfferRow[]; listName: Record<string, string>; whatsapp: string | null; waApi: boolean }) {
  const byCompany = new Map<string, OfferRow[]>();
  for (const r of rows) byCompany.set(r.company.id, [...(byCompany.get(r.company.id) ?? []), r]);
  const counts: Record<string, number> = {};
  const cards = [...byCompany.values()].map((offers) => {
    const { company: c, contacts } = offers[0];
    counts[c.status] = (counts[c.status] ?? 0) + 1;
    const emails = contacts.filter((x) => x.email).length;
    const phones = contacts.filter((x) => x.phone || x.mobile).length;
    const lists = [...new Set(offers.flatMap((o) => o.offer.watchlist_ids.map((id) => listName[id]).filter(Boolean)))];
    return {
      id: c.id,
      name: c.name,
      status: c.status,
      node: (
        <>
          <Link href={`/prospects/${c.id}`} className="font-semibold hover:text-cta" draggable={false}>{c.name}</Link>
          <div className="mt-0.5 line-clamp-2 text-xs text-ink-2">
            {offers[0].offer.title}
            {offers.length > 1 && <span className="text-muted"> · +{offers.length - 1} offre{offers.length > 2 ? "s" : ""}</span>}
          </div>
          {lists.length > 0 && <div className="mt-1.5 flex flex-wrap gap-1">{lists.map((n) => <span key={n} className="chip bg-soft text-ink-2">{n}</span>)}</div>}
          <div className="mt-1.5 text-xs text-muted">
            {contacts.length ? `${contacts.length} contact${contacts.length > 1 ? "s" : ""} · ${emails} e-mail${emails > 1 ? "s" : ""} · ${phones} tél.` : "Contact à trouver"}
          </div>
          <div className="mt-1.5"><CompanyComposer companyId={c.id} name={c.name} contacts={contacts} country={c.country ?? offers[0].offer.country} whatsapp={whatsapp} waApi={waApi} compact /></div>
        </>
      ),
    };
  });
  if (!cards.length) return <p className="card p-8 text-center text-sm text-muted">Aucun prospect ne correspond à ces filtres.</p>;
  return <Kanban kind="recrutement" cards={cards} counts={counts} perColumn={Number.MAX_SAFE_INTEGER} />;
}

function ContactRow({ c, companyId, country, whatsapp, waApi }: { c: ProspectContact; companyId: string; country: string | null; whatsapp: string | null; waApi: boolean }) {
  const phone = c.mobile || c.phone;
  const hidden = !c.revealed && !phone && !c.email;
  return (
    <tr className="border-b border-line last:border-0">
      <td className="px-3 py-2 font-medium">{c.full_name}</td>
      <td className="px-3 py-2 text-ink-2">{c.job_title ?? "—"}</td>
      {hidden ? (
        <td colSpan={2} className="px-3 py-2 text-muted">
          <Link href={`/prospects/${companyId}`} className="text-cta underline">Révéler les coordonnées</Link>
        </td>
      ) : (
        <>
          <td className="px-3 py-2 whitespace-nowrap">
            {phone ? <a href={`tel:${phone.replace(/\s+/g, "")}`} className="text-cta hover:underline">{phone}</a> : <span className="text-muted">—</span>}
            {phone && <PhoneKindChip phone={phone} country={country} />}
            {c.mobile && c.phone && c.phone !== c.mobile && <div className="text-xs text-muted">{c.phone}</div>}
            <div className="mt-1 flex flex-wrap gap-1.5">
              <ContactActions phone={pickPhone(c, country)} email={c.email} country={country} whatsapp={whatsapp} inbox={waApi ? { source: "recrutement", id: companyId, contactId: c.id } : null} compact />
              <MessageComposer source="recrutement" prospectId={companyId} contactId={c.id} prospectName={c.full_name} phone={pickPhone(c, country)} email={c.email} country={country} whatsapp={whatsapp} waApi={waApi} compact />
            </div>
          </td>
          <td className="px-3 py-2">{c.email ? <a href={`mailto:${c.email}`} className="break-all text-cta hover:underline">{c.email}</a> : <span className="text-muted">—</span>}</td>
        </>
      )}
      <td className="px-3 py-2">{c.linkedin_url ? <a href={c.linkedin_url} target="_blank" rel="noopener noreferrer" className="text-cta hover:underline">Profil ↗</a> : <span className="text-muted">—</span>}</td>
    </tr>
  );
}

/** Numéro à utiliser pour les boutons : le mobile s'il y en a un (WhatsApp), sinon le fixe. */
function pickPhone(c: ProspectContact, country: string | null) {
  return [c.mobile, c.phone].find((n) => phoneKind(n, country) === "mobile") ?? c.mobile ?? c.phone;
}

/** « Rédiger avec l'IA » au niveau de l'entreprise : avec le meilleur contact connu, ou sans contact (message à l'entreprise). */
function CompanyComposer({ companyId, name, contacts, country, whatsapp, waApi, compact }: { companyId: string; name: string; contacts: ProspectContact[]; country: string | null; whatsapp: string | null; waApi: boolean; compact?: boolean }) {
  const b = bestContact(contacts, country);
  return <MessageComposer source="recrutement" prospectId={companyId} contactId={b?.id} prospectName={b ? `${b.name} (${name})` : name} phone={b?.phone} email={b?.email} country={country} whatsapp={whatsapp} waApi={waApi} compact={compact} />;
}
