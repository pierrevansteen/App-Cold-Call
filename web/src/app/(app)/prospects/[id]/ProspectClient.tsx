"use client";
import Link from "next/link";
import { useActionState, useState, useTransition } from "react";
import {
  addActivity,
  addContact,
  deleteActivity,
  deleteContact,
  publishToOdoo,
  revealRecruiter,
  searchRecruiters,
} from "@/app/prospects-actions";
import { ProspectStatusSelect } from "@/components/ProspectStatus";
import { ContactActions, PhoneKindChip } from "@/components/ContactActions";
import { MessageComposer } from "@/components/MessageComposer";
import { phoneKind } from "@/lib/phone";
import { ACTIVITY_KINDS } from "@/lib/prospects/taxonomy";
import type { ProspectContact } from "@/lib/prospects/data";

type Result = { ok?: boolean; error?: string; message?: string; url?: string } | null;

/** Statut de l'entreprise (signal d'achat demandé pour « Démo », objection pour « Perdu »). */
export function StatusSelect({ id, status }: { id: string; status: string }) {
  return <ProspectStatusSelect source="recrutement" id={id} status={status} />;
}

export function OdooButton({ companyId, synced, link }: { companyId: string; synced: boolean; link: string | null }) {
  const [pending, start] = useTransition();
  const [res, setRes] = useState<Result>(null);
  return (
    <div className="flex flex-col items-end gap-1">
      <button disabled={pending} onClick={() => start(async () => setRes(await publishToOdoo(companyId)))} className="btn btn-ghost">
        {pending ? "Publication…" : synced ? "Mettre à jour dans Odoo" : "Publier sur Odoo"}
      </button>
      {res?.error && <span className="max-w-xs text-right text-xs text-bad">{res.error}</span>}
      {res?.ok && <span className="max-w-xs text-right text-xs text-good">{res.message} {res.url && <a href={res.url} target="_blank" rel="noreferrer" className="underline">Ouvrir</a>}</span>}
      {!res && link && <a href={link} target="_blank" rel="noreferrer" className="text-xs text-cta underline">Voir dans Odoo</a>}
    </div>
  );
}

export function Contacts({ companyId, contacts, lushaOn, country, whatsapp, waApi = false }: { companyId: string; contacts: ProspectContact[]; lushaOn: boolean; country: string | null; whatsapp: string | null; waApi?: boolean }) {
  const [searching, startSearch] = useTransition();
  const [searchRes, setSearchRes] = useState<Result>(null);
  const [revealing, setRevealing] = useState<string | null>(null);
  const [revealErr, setRevealErr] = useState<Record<string, string>>({});
  const [adding, setAdding] = useState(false);
  const [addState, addAction, addPending] = useActionState(addContact.bind(null, companyId), null);
  const [, startDel] = useTransition();

  const reveal = async (id: string) => {
    setRevealing(id);
    const r = await revealRecruiter(id, companyId);
    if (r?.error) setRevealErr((m) => ({ ...m, [id]: r.error! }));
    setRevealing(null);
  };

  return (
    <section className="card p-5">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="font-bold">Contacts</h2>
        <div className="flex gap-2">
          {lushaOn ? (
            <button disabled={searching} onClick={() => startSearch(async () => setSearchRes(await searchRecruiters(companyId)))} className="btn btn-primary">
              {searching ? "Recherche…" : "Trouver les recruteurs"}
            </button>
          ) : (
            <Link href="/reglages/integrations" className="btn btn-ghost" title="Connectez Lusha pour trouver les recruteurs automatiquement">Connecter Lusha</Link>
          )}
          <button onClick={() => setAdding(!adding)} className="btn btn-ghost">{adding ? "Fermer" : "Ajouter"}</button>
        </div>
      </div>
      {searchRes?.error && <p className="mt-3 text-sm text-bad">{searchRes.error}</p>}
      {searchRes?.message && <p className="mt-3 text-sm text-good">{searchRes.message}</p>}

      {adding && (
        <form action={addAction} className="mt-4 grid gap-3 rounded-2xl border border-line p-4 sm:grid-cols-2">
          <input name="full_name" required placeholder="Prénom et nom" className="input" />
          <input name="job_title" placeholder="Fonction (ex. Responsable RH)" className="input" />
          <input name="email" type="email" placeholder="Email" className="input" />
          <input name="phone" placeholder="Téléphone fixe" className="input" />
          <input name="mobile" placeholder="Mobile / WhatsApp" className="input" />
          <input name="linkedin_url" placeholder="Profil LinkedIn (URL)" className="input" />
          {addState?.error && <p className="text-sm text-bad sm:col-span-2">{addState.error}</p>}
          <div className="sm:col-span-2"><button disabled={addPending} className="btn btn-primary">{addPending ? "Ajout…" : "Ajouter le contact"}</button></div>
        </form>
      )}

      {contacts.length === 0 ? (
        <p className="mt-4 text-sm text-muted">Aucun contact pour l&apos;instant. {lushaOn ? "Lancez la recherche des recruteurs (RH et direction)." : "Ajoutez-le à la main, ou connectez Lusha."}</p>
      ) : (
        <ul className="mt-4 divide-y divide-line">
          {contacts.map((c) => (
            <li key={c.id} className="flex flex-wrap items-start justify-between gap-3 py-3">
              <div className="min-w-0">
                <div className="font-semibold">
                  {c.full_name}
                  {c.linkedin_url && <a href={c.linkedin_url} target="_blank" rel="noreferrer" className="ml-2 text-xs font-normal text-cta underline">LinkedIn</a>}
                </div>
                {c.job_title && <div className="text-sm text-ink-2">{c.job_title}</div>}
                <div className="mt-1 flex flex-wrap gap-x-4 gap-y-1 text-sm">
                  {c.email && <a href={`mailto:${c.email}`} className="text-cta hover:underline">{c.email}</a>}
                  {c.phone && <span><a href={`tel:${c.phone}`} className="hover:text-cta">☎ {c.phone}</a><PhoneKindChip phone={c.phone} country={country} /></span>}
                  {c.mobile && <span><a href={`tel:${c.mobile}`} className="hover:text-cta">📱 {c.mobile}</a><PhoneKindChip phone={c.mobile} country={country} /></span>}
                </div>
                <div className="mt-1.5 flex flex-wrap gap-1.5">
                  <ContactActions phone={[c.mobile, c.phone].find((n) => phoneKind(n, country) === "mobile") ?? c.mobile ?? c.phone} email={c.email} country={country} whatsapp={whatsapp} inbox={waApi ? { source: "recrutement", id: companyId, contactId: c.id } : null} />
                  <MessageComposer source="recrutement" prospectId={companyId} contactId={c.id} prospectName={c.full_name} phone={[c.mobile, c.phone].find((n) => phoneKind(n, country) === "mobile") ?? c.mobile ?? c.phone} email={c.email} country={country} whatsapp={whatsapp} waApi={waApi} />
                </div>
                {revealErr[c.id] && <div className="mt-1 text-xs text-bad">{revealErr[c.id]}</div>}
                <div className="mt-1 text-xs text-muted">
                  {c.source === "lusha" ? "Lusha" : c.source === "france_travail" ? "Publié dans l'offre" : "Ajouté à la main"}
                  {c.odoo_partner_id ? " · dans Odoo" : ""}
                </div>
              </div>
              <div className="flex items-center gap-3">
                {c.source === "lusha" && !c.revealed && (
                  <button disabled={revealing === c.id} onClick={() => reveal(c.id)} className="btn btn-ghost" title="Consomme des crédits Lusha">
                    {revealing === c.id ? "…" : "Révéler email et téléphone"}
                  </button>
                )}
                <button onClick={() => confirm(`Retirer ${c.full_name} ?`) && startDel(() => deleteContact(c.id, companyId))} className="text-xs text-muted hover:text-bad">Retirer</button>
              </div>
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

function nowLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

export function ActivityForm({ companyId, contacts }: { companyId: string; contacts: { id: string; full_name: string }[] }) {
  const [state, action, pending] = useActionState(addActivity.bind(null, companyId), null);
  const [kind, setKind] = useState("call");
  return (
    <form action={action} key={state?.ok ? Date.now() : "form"} className="space-y-3">
      <div className="flex flex-wrap gap-1">
        {ACTIVITY_KINDS.map((k) => (
          <label key={k.key} className={`cursor-pointer rounded-full border px-3 py-1.5 text-sm font-medium ${kind === k.key ? "border-cta bg-soft text-cta" : "border-line text-ink-2 hover:border-cta"}`}>
            <input type="radio" name="kind" value={k.key} checked={kind === k.key} onChange={() => setKind(k.key)} className="sr-only" />
            {k.short}
          </label>
        ))}
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <select name="contact_id" className="input" defaultValue="">
          <option value="">Sans contact précis</option>
          {contacts.map((c) => <option key={c.id} value={c.id}>{c.full_name}</option>)}
        </select>
        <input type="datetime-local" name="happened_at" defaultValue={nowLocal()} className="input" />
      </div>
      <textarea name="body" rows={3} placeholder={kind === "note" ? "Votre note…" : "Ce qui s'est dit, la suite prévue…"} className="input" />
      {state?.error && <p className="text-sm text-bad">{state.error}</p>}
      {state?.message && <p className="text-sm text-good">{state.message}</p>}
      <button disabled={pending} className="btn btn-primary">{pending ? "Enregistrement…" : "Ajouter à l'historique"}</button>
    </form>
  );
}

export function DeleteActivity({ id, companyId }: { id: string; companyId: string }) {
  const [pending, start] = useTransition();
  return (
    <button disabled={pending} onClick={() => confirm("Supprimer cette entrée de l'historique ?") && start(() => deleteActivity(id, companyId))} className="text-xs text-muted hover:text-bad">
      Supprimer
    </button>
  );
}
