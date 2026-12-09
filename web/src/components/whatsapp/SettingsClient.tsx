"use client";
import { useActionState, useState, useTransition } from "react";
import { checkWaSubscription, deleteKnowledge, deleteWaNumber, saveAgentSettings, saveKnowledge, saveWaNumber, setWaNumberDisabled } from "@/app/whatsapp-actions";

type Member = { id: string; name: string };
type Country = { key: string; label: string };
type NumberRow = {
  id: string;
  label: string;
  phone_number_id: string;
  waba_id: string;
  country: string | null;
  members: string[];
  status: string;
};

function Feedback({ state }: { state: { ok?: boolean; error?: string; message?: string } | null }) {
  if (!state) return null;
  if (state.error) return <p className="text-sm text-bad">{state.error}</p>;
  return <p className="text-sm text-good">{state.message ?? "Enregistré."}</p>;
}

/** Ajout ou modification d'un numéro WhatsApp Business (admin). */
export function NumberForm({ members, countries, number }: { members: Member[]; countries: Country[]; number?: NumberRow }) {
  const [state, action, pending] = useActionState(saveWaNumber, null);
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={number ? "text-xs font-medium text-cta hover:underline" : "btn btn-primary"}>
        {number ? "Modifier" : "Ajouter un numéro"}
      </button>
    );
  return (
    <form action={action} className="mt-3 w-full space-y-3 rounded-2xl border border-line bg-softer p-4">
      {number && <input type="hidden" name="id" value={number.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="label">Nom du numéro</span>
          <input name="label" defaultValue={number?.label ?? ""} placeholder="FLUGIA Belgique" className="input" required />
        </label>
        <label className="block space-y-1">
          <span className="label">Pays des prospects</span>
          <select name="country" defaultValue={number?.country ?? "be"} className="input">
            {countries.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="label">Phone Number ID</span>
          <input name="phone_number_id" defaultValue={number?.phone_number_id ?? ""} inputMode="numeric" placeholder="1234567890123456" className="input font-mono text-sm" required />
        </label>
        <label className="block space-y-1">
          <span className="label">WhatsApp Business Account ID</span>
          <input name="waba_id" defaultValue={number?.waba_id ?? ""} inputMode="numeric" placeholder="1029384756" className="input font-mono text-sm" required />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="label">Jeton d&apos;accès permanent {number && <span className="font-normal text-muted">(laisser vide pour garder l&apos;actuel)</span>}</span>
        <input name="token" type="password" autoComplete="off" placeholder="EAAG…" className="input font-mono text-sm" required={!number} />
        <span className="block text-xs text-muted">Jeton d&apos;un utilisateur système Meta avec les droits whatsapp_business_messaging et whatsapp_business_management. Il est chiffré avant d&apos;être enregistré.</span>
      </label>
      <fieldset className="space-y-1.5">
        <legend className="label">Membres qui utilisent ce numéro</legend>
        <p className="text-xs text-muted">Ils voient ses conversations et peuvent écrire avec. Les administrateurs voient tous les numéros.</p>
        <div className="flex flex-wrap gap-x-4 gap-y-1.5">
          {members.map((m) => (
            <label key={m.id} className="flex items-center gap-1.5 text-sm">
              <input type="checkbox" name="members" value={m.id} defaultChecked={number?.members.includes(m.id)} className="accent-[var(--color-cta)]" /> {m.name}
            </label>
          ))}
        </div>
      </fieldset>
      <Feedback state={state} />
      <div className="flex gap-2">
        <button disabled={pending} className="btn btn-primary">{pending ? "Vérification auprès de Meta…" : number ? "Enregistrer" : "Connecter le numéro"}</button>
        <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost">Fermer</button>
      </div>
    </form>
  );
}

export function NumberRowActions({ id, label, disabled }: { id: string; label: string; disabled: boolean }) {
  const [pending, start] = useTransition();
  return (
    <span className="flex items-center gap-3 text-xs">
      <button type="button" disabled={pending} onClick={() => start(async () => void (await setWaNumberDisabled(id, !disabled)))} className="font-medium text-muted hover:text-cta">
        {disabled ? "Réactiver" : "Désactiver"}
      </button>
      <button
        type="button"
        disabled={pending}
        onClick={() => {
          if (confirm(`Supprimer le numéro « ${label} » ? Ses conversations, messages et campagnes seront supprimés de l'app (pas de WhatsApp).`)) start(async () => void (await deleteWaNumber(id)));
        }}
        className="font-medium text-muted hover:text-bad"
      >
        Supprimer
      </button>
    </span>
  );
}

const DAYS = [
  { n: 1, l: "Lun" },
  { n: 2, l: "Mar" },
  { n: 3, l: "Mer" },
  { n: 4, l: "Jeu" },
  { n: 5, l: "Ven" },
  { n: 6, l: "Sam" },
  { n: 7, l: "Dim" },
];

export function AgentForm({
  number,
  members,
  disabled,
}: {
  number: { id: string; ai_enabled: boolean; ai_instructions: string | null; ai_schedule: string; ai_hours_start: number; ai_hours_end: number; ai_days: number[]; ai_max_replies: number; ai_handoff_to: string | null };
  members: Member[];
  disabled: boolean;
}) {
  const [state, action, pending] = useActionState(saveAgentSettings.bind(null, number.id), null);
  const [schedule, setSchedule] = useState(number.ai_schedule);
  return (
    <form action={action} className="space-y-4">
      <fieldset disabled={disabled} className="space-y-4">
        <label className="flex items-center gap-2 text-sm font-semibold">
          <input type="checkbox" name="ai_enabled" defaultChecked={number.ai_enabled} className="h-4 w-4 accent-[var(--color-cta)]" /> L&apos;agent IA répond automatiquement sur ce numéro
        </label>
        <label className="block space-y-1">
          <span className="label">Consignes prioritaires pour ce numéro</span>
          <span className="block text-xs text-muted">Ton, langue, ce qu&apos;il doit proposer (un appel, une démo, un lien d&apos;agenda), ce qu&apos;il ne doit jamais dire ou faire. Ces consignes l&apos;emportent toujours sur la base de connaissances (site, documents) et sur le contexte « IA & analyse » : par exemple, « Ne communique jamais de prix » est respecté même si les prix figurent sur le site.</span>
          <textarea name="ai_instructions" rows={5} maxLength={4000} defaultValue={number.ai_instructions ?? ""} placeholder={"Ex. : Vouvoie toujours. Propose un appel de 15 minutes avec Pierre (lien : https://…). Ne donne jamais de prix : dis qu'un conseiller rappelle."} className="input text-sm" />
        </label>
        <div className="grid gap-4 sm:grid-cols-2">
          <label className="block space-y-1">
            <span className="label">Quand répond-il ?</span>
            <select name="ai_schedule" value={schedule} onChange={(e) => setSchedule(e.target.value)} className="input text-sm">
              <option value="always">Tout le temps</option>
              <option value="outside_hours">Seulement en dehors des heures de bureau</option>
            </select>
          </label>
          <label className="block space-y-1">
            <span className="label">Réponses automatiques max. par conversation</span>
            <input name="ai_max_replies" type="number" min={1} max={50} defaultValue={number.ai_max_replies} className="input text-sm" />
          </label>
        </div>
        {schedule === "outside_hours" && (
          <div className="space-y-2 rounded-xl bg-softer p-3">
            <span className="label">Heures de bureau (heure de Bruxelles)</span>
            <div className="flex flex-wrap items-center gap-2 text-sm">
              de <input name="ai_hours_start" type="number" min={0} max={23} defaultValue={number.ai_hours_start} className="input w-20" /> h à
              <input name="ai_hours_end" type="number" min={1} max={24} defaultValue={number.ai_hours_end} className="input w-20" /> h
            </div>
            <div className="flex flex-wrap gap-3">
              {DAYS.map((d) => (
                <label key={d.n} className="flex items-center gap-1 text-sm">
                  <input type="checkbox" name="ai_days" value={d.n} defaultChecked={number.ai_days.includes(d.n)} className="accent-[var(--color-cta)]" /> {d.l}
                </label>
              ))}
            </div>
          </div>
        )}
        {schedule !== "outside_hours" && (
          <>
            <input type="hidden" name="ai_hours_start" value={number.ai_hours_start} />
            <input type="hidden" name="ai_hours_end" value={number.ai_hours_end} />
            {number.ai_days.map((d) => <input key={d} type="hidden" name="ai_days" value={d} />)}
          </>
        )}
        <label className="block space-y-1">
          <span className="label">Quand l&apos;agent passe la main, attribuer la conversation à</span>
          <select name="ai_handoff_to" defaultValue={number.ai_handoff_to ?? ""} className="input text-sm">
            <option value="">Personne (prévenir les membres du numéro)</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
      </fieldset>
      <Feedback state={state} />
      {!disabled && <button disabled={pending} className="btn btn-primary">{pending ? "Enregistrement…" : "Enregistrer"}</button>}
    </form>
  );
}

export function KnowledgeForm({ numbers, doc }: { numbers: { id: string; label: string }[]; doc?: { id: string; title: string; content: string; number_id: string | null } }) {
  const [state, action, pending] = useActionState(saveKnowledge, null);
  const [open, setOpen] = useState(false);
  if (!open)
    return (
      <button type="button" onClick={() => setOpen(true)} className={doc ? "text-xs font-medium text-cta hover:underline" : "btn btn-ghost"}>
        {doc ? "Modifier" : "Ajouter un document"}
      </button>
    );
  return (
    <form action={action} className="mt-3 w-full space-y-3 rounded-2xl border border-line bg-softer p-4">
      {doc && <input type="hidden" name="id" value={doc.id} />}
      <div className="grid gap-3 sm:grid-cols-[1fr_220px]">
        <input name="title" defaultValue={doc?.title ?? ""} placeholder="Titre (ex. Tarifs 2027, FAQ, Process d'onboarding)" className="input" required maxLength={120} />
        <select name="number_id" defaultValue={doc?.number_id ?? ""} className="input text-sm" aria-label="Numéro concerné">
          <option value="">Tous les numéros</option>
          {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
        </select>
      </div>
      <textarea name="content" rows={10} maxLength={30000} defaultValue={doc?.content ?? ""} placeholder="Collez le texte : questions fréquentes, offres, conditions, horaires… Séparez les sujets par des lignes vides." className="input text-sm" required />
      <Feedback state={state} />
      <div className="flex gap-2">
        <button disabled={pending} className="btn btn-primary">{pending ? "Enregistrement…" : "Enregistrer"}</button>
        <button type="button" onClick={() => setOpen(false)} className="btn btn-ghost">Fermer</button>
      </div>
    </form>
  );
}

export function DeleteKnowledge({ id, title }: { id: string; title: string }) {
  const [pending, start] = useTransition();
  return (
    <button type="button" disabled={pending} onClick={() => confirm(`Supprimer « ${title} » ?`) && start(() => deleteKnowledge(id))} className="text-xs font-medium text-muted hover:text-bad">
      Supprimer
    </button>
  );
}

/** État de la réception des messages (abonnement du compte WhatsApp à l'app Meta) : vérifier, réabonner. */
export function SubscriptionStatus({ id, subscribedAt, error, admin }: { id: string; subscribedAt: string | null; error: string | null; admin: boolean }) {
  const [pending, start] = useTransition();
  const [info, setInfo] = useState<{ ok: boolean; text: string } | null>(null);
  const ok = info ? info.ok : !error && !!subscribedAt;
  const text = info?.text ?? (error ? error : subscribedAt ? "Les messages reçus sont transmis à FLUGIA." : "Réception des messages pas encore vérifiée.");
  const run = (repair: boolean) =>
    start(async () => {
      const r = await checkWaSubscription(id, repair);
      setInfo({ ok: !!r?.ok, text: r?.message ?? r?.error ?? "" });
    });
  return (
    <div className={`mt-2 rounded-xl px-3 py-2 text-xs ${ok ? "bg-good-bg text-good" : error || info ? "bg-bad-bg text-bad" : "bg-softer text-muted"}`}>
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span>
          <b>{ok ? "Réception des messages : OK" : error || info ? "Réception des messages : bloquée" : "Réception des messages"}</b> · {text}
        </span>
        <span className="flex shrink-0 gap-3 font-semibold">
          <button type="button" disabled={pending} onClick={() => run(false)} className="hover:underline">{pending ? "…" : "Vérifier"}</button>
          {admin && !ok && <button type="button" disabled={pending} onClick={() => run(true)} className="hover:underline">Réabonner</button>}
        </span>
      </div>
    </div>
  );
}
