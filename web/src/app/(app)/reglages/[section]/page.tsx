import Link from "next/link";
import { notFound } from "next/navigation";
import { PageHeader } from "@/components/PageHeader";
import { getAiSettings, getIntegrations, getViewer, listMembers, usedCalls } from "@/lib/data";
import { saveAi, saveProfile, saveWorkspace } from "@/app/actions";
import { AddUserForm, UserRowActions } from "./UserManager";
import { OdooCard } from "./OdooForm";
import { ProspectSources } from "./ProspectSources";
import { WhatsappCard } from "./WhatsappCard";
import { WhatsappSettings } from "@/components/whatsapp/Settings";
import { getJoobleStatus } from "@/lib/prospects/sources";
import { getMapsSourceStatus } from "@/lib/prospects/maps/data";
import { Watchlists } from "./Watchlists";
import { isDemo } from "@/lib/supabase/server";
import { SALES_CALL_TYPE } from "@/lib/types";

// Les actions de Réglages › Listes (création d'une liste Maps) poursuivent la recherche en arrière-plan.
export const maxDuration = 300;

const SECTIONS = [
  { key: "compte", label: "Mon compte" },
  { key: "espace", label: "Espace" },
  { key: "membres", label: "Membres" },
  { key: "ia", label: "IA & analyse" },
  { key: "listes", label: "Listes de prospection" },
  { key: "integrations", label: "Intégrations" },
  { key: "whatsapp", label: "WhatsApp" },
  { key: "facturation", label: "Facturation" },
];

export default async function Settings({ params, searchParams }: { params: Promise<{ section: string }>; searchParams: Promise<Record<string, string>> }) {
  const { section } = await params;
  const sp = await searchParams;
  if (!SECTIONS.some((s) => s.key === section)) notFound();
  const v = (await getViewer())!;
  const admin = v.role !== "member";

  return (
    <>
      <PageHeader title="Réglages" />
      <div className="grid gap-6 md:grid-cols-[200px_1fr]">
        <nav className="flex flex-row flex-wrap gap-1 md:flex-col">
          {SECTIONS.map((s) => (
            <Link key={s.key} href={`/reglages/${s.key}`} className={`rounded-xl px-3 py-2 text-sm font-medium ${s.key === section ? "bg-soft text-cta" : "text-ink-2 hover:bg-white"}`}>
              {s.label}
            </Link>
          ))}
        </nav>
        <div className="space-y-5">
          {section === "compte" && (
            <Card title="Mon compte" desc="Votre identité, votre langue et vos préférences.">
              <form action={saveProfile} className="space-y-4">
                <Field label="Prénom et nom"><input name="full_name" defaultValue={v.full_name} className="input" /></Field>
                <Field label="Email" hint="Adresse de connexion, non modifiable ici."><input value={v.email} disabled className="input bg-softer" /></Field>
                <Field label="Langue de l'interface">
                  <select name="ui_language" className="input" defaultValue="auto">
                    <option value="auto">Automatique (langue du navigateur)</option>
                    <option value="fr">Français</option>
                    <option value="en">English</option>
                    <option value="nl">Nederlands</option>
                  </select>
                </Field>
                <label className="flex items-center gap-2 text-sm">
                  <input type="checkbox" name="analytics_consent" className="accent-[var(--color-cta)]" /> J&apos;accepte la mesure d&apos;audience anonyme pour améliorer le produit.
                </label>
                <Save />
              </form>
              <div className="mt-6 border-t border-line pt-5">
                <div className="text-sm font-semibold text-bad">Supprimer le compte</div>
                <p className="mt-1 text-xs text-muted">Supprime votre compte et, si vous êtes seul propriétaire, l&apos;espace, les appels, les analyses et les enregistrements. Écrivez à support@flugia.com pour lancer la suppression.</p>
              </div>
            </Card>
          )}

          {section === "espace" && (
            <Card title="Espace" desc="Le nom de votre espace de travail, visible par tous ses membres.">
              <form action={saveWorkspace} className="space-y-4">
                <Field label="Nom de l'espace"><input name="name" defaultValue={v.workspace.name} className="input" disabled={!admin} /></Field>
                {admin && <Save />}
              </form>
            </Card>
          )}

          {section === "membres" && <Members wsId={v.workspace.id} owner={v.role === "owner"} me={v.user_id} />}
          {section === "ia" && <Ai wsId={v.workspace.id} admin={admin} />}
          {section === "listes" && <Watchlists wsId={v.workspace.id} sp={sp} />}
          {section === "integrations" && <Integrations wsId={v.workspace.id} admin={admin} status={sp.ok ?? sp.erreur} whatsapp={v.whatsapp} />}
          {section === "whatsapp" && <WhatsappSettings wsId={v.workspace.id} admin={admin} />}
          {section === "facturation" && <Billing wsId={v.workspace.id} plan={v.workspace.plan} limit={v.workspace.trial_calls_limit} admin={admin} ok={!!sp.ok} />}
        </div>
      </div>
    </>
  );
}

function Card({ title, desc, children }: { title: string; desc?: string; children: React.ReactNode }) {
  return (
    <section className="card p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      {desc && <p className="mt-1 text-sm text-muted">{desc}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}
function Field({ label, hint, children }: { label: string; hint?: string; children: React.ReactNode }) {
  return (
    <label className="block space-y-1.5">
      <span className="label">{label}</span>
      {hint && <span className="block text-xs text-muted">{hint}</span>}
      {children}
    </label>
  );
}
const Save = () => <button className="btn btn-primary">Enregistrer</button>;

async function Members({ wsId, owner, me }: { wsId: string; owner: boolean; me: string }) {
  const members = await listMembers(wsId);
  const ROLE = { owner: "Propriétaire", admin: "Admin", member: "Membre" };
  return (
    <Card title="Membres" desc="Qui a accès à l'espace, et avec quel rôle. Seul le propriétaire ajoute ou retire des utilisateurs et gère les mots de passe.">
      {owner && <AddUserForm />}
      <ul className="mt-5 divide-y divide-line">
        {members.map((m) => (
          <li key={m.user_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
            <div>
              <div className="text-sm font-semibold">{m.full_name || m.email}</div>
              <div className="text-xs text-muted">{m.email}</div>
            </div>
            <div className="flex items-center gap-4">
              {owner && (m.role !== "owner" || m.user_id === me) && (
                <UserRowActions userId={m.user_id} name={m.full_name || m.email} isOwner={m.role === "owner"} />
              )}
              <span className={`chip ${m.role === "owner" ? "bg-good-bg text-good" : "bg-soft text-ink-2"}`}>{ROLE[m.role]}</span>
            </div>
          </li>
        ))}
      </ul>
    </Card>
  );
}

async function Ai({ wsId, admin }: { wsId: string; admin: boolean }) {
  const s = await getAiSettings(wsId);
  return (
    <Card title="IA & analyse" desc="Ce que l'IA sait de votre entreprise pour analyser vos appels. Plus c'est précis, plus le coaching est juste.">
      <form action={saveAi} className="space-y-5">
        <fieldset disabled={!admin} className="space-y-5">
          <Field label="Langue des analyses" hint="Langue des résumés, du coaching et des emails de suivi.">
            <select name="analysis_language" defaultValue={s.analysis_language} className="input">
              <option value="fr">Français</option><option value="en">Anglais</option><option value="nl">Néerlandais</option><option value="es">Espagnol</option>
            </select>
          </Field>
          <Field label="Types d'appel" hint="Un par ligne. « Vente » est toujours présent : seuls les appels de vente alimentent « Ce qui fait signer », « Objections » et « Signaux d'achat ». L'IA détecte le type automatiquement, modifiable sur chaque appel.">
            <div className="mb-2 flex flex-wrap gap-1.5">
              {s.call_types.map((t) => (
                <span key={t} className={`chip ${t === SALES_CALL_TYPE ? "bg-good-bg text-good" : "bg-soft text-ink-2"}`}>{t}</span>
              ))}
            </div>
            <textarea name="call_types" rows={5} defaultValue={s.call_types.join("\n")} className="input" />
          </Field>
          <Field label="Secteur d'activité"><input name="industry" defaultValue={s.industry ?? ""} className="input" placeholder="Ex. logiciel marketing pour PME" /></Field>
          <Field label="Vos offres" hint="Ce que vous vendez, à qui et à quel prix. 600 caractères maximum.">
            <textarea name="offers" maxLength={600} rows={3} defaultValue={s.offers ?? ""} className="input" />
          </Field>
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Entreprises visées" hint="Une par ligne ou séparées par des virgules."><textarea name="target_companies" rows={3} defaultValue={s.target_companies.join("\n")} className="input" /></Field>
            <Field label="Interlocuteurs" hint="Les postes à qui vous vendez."><textarea name="target_roles" rows={3} defaultValue={s.target_roles.join("\n")} className="input" /></Field>
          </div>
          <Field label="Contexte de l'entreprise" hint="Ce qui vous différencie, vos arguments clés, vos concurrents."><textarea name="company_context" rows={4} defaultValue={s.company_context ?? ""} className="input" /></Field>
          <Field label="Persona cible" hint="Le profil du prospect idéal, pour situer les signaux d'achat."><textarea name="persona" rows={3} defaultValue={s.persona ?? ""} className="input" /></Field>
          <Field label="Glossaire métier" hint="Noms de produits, acronymes, clients récurrents : améliore la transcription et l'analyse."><textarea name="glossary" rows={3} defaultValue={s.glossary ?? ""} className="input" /></Field>
          <Field label="Catégories d'objections" hint="Les catégories que l'IA utilise, et celles proposées quand un prospect passe en « Perdu ». Ajoutez les vôtres."><textarea name="objection_taxonomy" rows={3} defaultValue={s.objection_taxonomy.join("\n")} className="input" /></Field>
          <Field label="Types de signaux d'achat" hint="Proposés (et obligatoires) quand un prospect passe en « Démo ». Un par ligne."><textarea name="signal_taxonomy" rows={4} defaultValue={s.signal_taxonomy.join("\n")} className="input" /></Field>
          <Field label="Objectifs de message" hint="Proposés quand un commercial rédige un e-mail ou un WhatsApp avec l'IA (« Rédiger avec l'IA » sur chaque prospect). Un par ligne."><textarea name="message_goals" rows={5} defaultValue={s.message_goals.join("\n")} className="input" /></Field>
        </fieldset>
        {admin ? <Save /> : <p className="text-xs text-muted">Seuls les administrateurs peuvent modifier ces réglages.</p>}
      </form>
    </Card>
  );
}

async function Integrations({ wsId, admin, status, whatsapp }: { wsId: string; admin: boolean; status?: string; whatsapp: string | null }) {
  const [list, jooble, maps] = await Promise.all([getIntegrations(wsId), isDemo ? [] : getJoobleStatus(wsId), getMapsSourceStatus(wsId)]);
  const hs = list.find((i) => i.provider === "hubspot");
  const odoo = list.find((i) => i.provider === "odoo");
  return (
    <>
    <Card title="Intégrations" desc="Envoyez automatiquement le résumé de chaque appel dans votre CRM.">
      {status === "hubspot" && <p className="mb-4 rounded-xl bg-good-bg p-3 text-sm text-good">HubSpot est connecté.</p>}
      <div className="space-y-3">
        <div className="flex items-center justify-between rounded-2xl border border-line p-4">
          <div>
            <div className="font-semibold">HubSpot</div>
            <div className="text-xs text-muted">{hs ? `Connecté · ${hs.account_label ?? ""}` : "Une note est ajoutée sur le contact après chaque appel. Droits administrateur HubSpot requis."}</div>
          </div>
          {hs ? <span className="chip bg-good-bg text-good">Connecté</span> : admin && !isDemo ? <a href="/api/integrations/hubspot/start" className="btn btn-primary">Connecter</a> : <span className="chip bg-soft text-muted">Admin requis</span>}
        </div>
        <OdooCard connected={!!odoo} label={odoo?.account_label ?? null} admin={admin && !isDemo} />
        {["Pipedrive", "Salesforce"].map((n) => (
          <div key={n} className="flex items-center justify-between rounded-2xl border border-line p-4 opacity-70">
            <div className="font-semibold">{n}</div>
            <span className="chip bg-soft text-muted">Bientôt</span>
          </div>
        ))}
      </div>
    </Card>
    <Card title="WhatsApp" desc="Votre numéro personnel, utilisé par les boutons WhatsApp des prospects.">
      <WhatsappCard number={whatsapp} disabled={isDemo} />
      <p className="mt-3 text-xs text-muted">
        Pour recevoir les messages dans l&apos;app, les rattacher aux prospects et faire répondre l&apos;agent IA : <Link href="/reglages/whatsapp" className="text-cta hover:underline">Réglages › WhatsApp (WhatsApp Business)</Link>.
      </p>
    </Card>
    <Card title="Prospection" desc="Sources des offres d'emploi et des coordonnées des recruteurs pour la page Prospects.">
      <ProspectSources connected={list.map((i) => i.provider)} admin={admin && !isDemo} jooble={jooble} maps={maps} />
    </Card>
    </>
  );
}

async function Billing({ wsId, plan, limit, admin, ok }: { wsId: string; plan: string; limit: number; admin: boolean; ok: boolean }) {
  const used = await usedCalls(wsId);
  return (
    <Card title="Facturation" desc="Votre abonnement et votre consommation.">
      {ok && <p className="mb-4 rounded-xl bg-good-bg p-3 text-sm text-good">Merci ! Votre abonnement est actif.</p>}
      <div className="rounded-2xl border border-line p-5">
        <div className="text-xs font-semibold uppercase tracking-wide text-muted">Formule</div>
        <div className="mt-1 text-lg font-bold">{plan === "trial" ? "Essai gratuit" : "FLUGIA Appels Pro"}</div>
        {plan === "trial" ? (
          <>
            <p className="text-sm text-muted">{limit} appels offerts, sans carte bancaire et sans limite de temps.</p>
            <div className="mt-4 h-2 rounded-full bg-soft"><div className="bg-flugia h-2 rounded-full" style={{ width: `${Math.min(100, (used / limit) * 100)}%` }} /></div>
            <div className="mt-1.5 text-xs text-muted">{used} / {limit} appels utilisés</div>
            {admin && !isDemo && (
              <form action="/api/stripe/checkout" method="post" className="mt-5"><button className="btn btn-primary">Passer à l&apos;abonnement</button></form>
            )}
          </>
        ) : (
          <>
            <p className="text-sm text-muted">Appels illimités · {used} appels analysés.</p>
            {admin && <form action="/api/stripe/portal" method="post" className="mt-5"><button className="btn btn-ghost">Gérer l&apos;abonnement et les factures</button></form>}
          </>
        )}
      </div>
    </Card>
  );
}
