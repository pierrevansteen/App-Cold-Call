"use client";
import { useActionState, useState, useTransition } from "react";
import { deleteWaAutomation, saveWaAutomation, toggleWaAutomation } from "@/app/whatsapp-campaign-actions";
import { ACTION_TYPES, AUTO_STATUSES, TRIGGERS, type Automation } from "@/lib/whatsapp/automations/rules";
import { VAR_FIELDS } from "@/lib/whatsapp/util";

type Opt = { id: string; label: string };
type Tpl = { id: string; name: string; language: string; var_count: number };
type Draft = Pick<Automation, "name" | "trigger" | "keywords" | "delay_hours" | "number_id" | "actions"> & { id?: string };
type ActionDraft = { type: string; text?: string; template_id?: string; variables?: { field: string; text?: string }[]; status?: string; user_id?: string };

const PRESETS: { label: string; draft: Draft }[] = [
  {
    label: "Question de prix → un humain reprend",
    draft: { name: "Question de prix", trigger: "keyword", keywords: ["prix", "tarif", "combien", "devis", "coût"], delay_hours: 72, number_id: null, actions: [{ type: "pause_ai" }, { type: "notify" }] },
  },
  {
    label: "Le prospect répond → « En discussion »",
    draft: { name: "Réponse d'un prospect", trigger: "message_received", keywords: [], delay_hours: 72, number_id: null, actions: [{ type: "status", status: "in_progress" }] },
  },
  {
    label: "Relance après 3 jours sans réponse",
    draft: { name: "Relance J+3", trigger: "no_reply", keywords: [], delay_hours: 72, number_id: null, actions: [{ type: "template", template_id: "", variables: [] }, { type: "status", status: "follow_up" }] },
  },
  {
    label: "Demande de rendez-vous → prévenir",
    draft: { name: "Demande de RDV", trigger: "keyword", keywords: ["rendez-vous", "rdv", "rappeler", "appelez-moi", "disponible"], delay_hours: 72, number_id: null, actions: [{ type: "notify" }, { type: "note", text: "Le prospect demande un rendez-vous sur WhatsApp." }] },
  },
];

const EMPTY: Draft = { name: "", trigger: "message_received", keywords: [], delay_hours: 72, number_id: null, actions: [{ type: "notify" }] };

export function AutomationEditor({ numbers, templates, members, rule }: { numbers: Opt[]; templates: Tpl[]; members: Opt[]; rule?: Automation }) {
  const [open, setOpen] = useState(false);
  const [draft, setDraft] = useState<Draft>(rule ?? EMPTY);
  const [version, setVersion] = useState(0);
  if (!open)
    return rule ? (
      <button type="button" onClick={() => setOpen(true)} className="text-xs font-medium text-cta hover:underline">Modifier</button>
    ) : (
      <div className="space-y-3">
        <button type="button" onClick={() => setOpen(true)} className="btn btn-primary">Nouvelle automatisation</button>
        <div>
          <div className="label mb-1.5">Ou partir d&apos;un exemple</div>
          <div className="flex flex-wrap gap-2">
            {PRESETS.map((p) => (
              <button key={p.label} type="button" onClick={() => { setDraft(p.draft); setVersion((x) => x + 1); setOpen(true); }} className="chip border border-line bg-white px-3 py-1 text-ink-2 hover:border-cta hover:text-cta">
                {p.label}
              </button>
            ))}
          </div>
        </div>
      </div>
    );
  return <AutomationForm key={version} draft={draft} numbers={numbers} templates={templates} members={members} onClose={() => setOpen(false)} />;
}

function AutomationForm({ draft, numbers, templates, members, onClose }: { draft: Draft; numbers: Opt[]; templates: Tpl[]; members: Opt[]; onClose: () => void }) {
  const [state, action, pending] = useActionState(saveWaAutomation, null);
  const [trigger, setTrigger] = useState<string>(draft.trigger);
  const [actions, setActions] = useState<ActionDraft[]>([0, 1, 2].map((i) => (draft.actions[i] as ActionDraft | undefined) ?? { type: "" }));
  const setType = (i: number, type: string) => setActions(actions.map((a, k) => (k === i ? { type } : a)));
  const days = Math.round(draft.delay_hours / 24);

  return (
    <form action={action} className="space-y-4 rounded-2xl border border-line bg-softer p-4">
      {draft.id && <input type="hidden" name="id" value={draft.id} />}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="label">Nom</span>
          <input name="name" defaultValue={draft.name} required maxLength={120} className="input" placeholder="Relance J+3" />
        </label>
        <label className="block space-y-1">
          <span className="label">Numéro</span>
          <select name="number_id" defaultValue={draft.number_id ?? ""} className="input text-sm">
            <option value="">Tous les numéros</option>
            {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
        </label>
      </div>

      <fieldset className="space-y-2">
        <legend className="label">Quand</legend>
        <select name="trigger" value={trigger} onChange={(e) => setTrigger(e.target.value)} className="input text-sm">
          {TRIGGERS.map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
        </select>
        <p className="text-xs text-muted">{TRIGGERS.find((t) => t.key === trigger)?.hint}</p>
        {trigger === "keyword" && <input name="keywords" defaultValue={draft.keywords.join(", ")} placeholder="prix, tarif, devis" className="input text-sm" />}
        {trigger === "no_reply" && (
          <label className="flex flex-wrap items-center gap-2 text-sm">
            Après
            <select name="delay_hours" defaultValue={String(days * 24 || 72)} className="input w-auto text-sm">
              {[1, 2, 3, 5, 7, 14, 30].map((d) => <option key={d} value={d * 24}>{d} jour{d > 1 ? "s" : ""}</option>)}
            </select>
            sans réponse à notre dernier message (une seule relance par règle tant que le contact ne répond pas).
          </label>
        )}
      </fieldset>

      <fieldset className="space-y-3">
        <legend className="label">Alors (jusqu&apos;à 3 actions, dans l&apos;ordre)</legend>
        {actions.map((a, i) => (
          <div key={i} className="space-y-2 rounded-xl border border-line bg-white p-3">
            <select name={`action_${i + 1}`} value={a.type ?? ""} onChange={(e) => setType(i, e.target.value)} className="input text-sm" aria-label={`Action ${i + 1}`}>
              <option value="">{i === 0 ? "Choisir une action" : "— Aucune —"}</option>
              {ACTION_TYPES.filter((t) => !(trigger === "no_reply" && t.key === "reply")).map((t) => <option key={t.key} value={t.key}>{t.label}</option>)}
            </select>
            {ACTION_TYPES.find((t) => t.key === a.type && "hint" in t) && <p className="text-xs text-muted">{(ACTION_TYPES.find((t) => t.key === a.type) as { hint?: string }).hint}</p>}
            {(a.type === "reply" || a.type === "note") && (
              <>
                <textarea name={`action_${i + 1}_text`} rows={3} defaultValue={a.text ?? ""} maxLength={a.type === "reply" ? 4000 : 1000} className="input text-sm" placeholder={a.type === "reply" ? "Bonjour {prenom}, merci pour votre message ! Un conseiller vous répond dans la journée." : "Commentaire ajouté à la fiche"} />
                <p className="text-xs text-muted">Champs utilisables : {"{prenom}"}, {"{nom}"}, {"{ville}"}, {"{categorie}"}.</p>
              </>
            )}
            {a.type === "template" && <TemplateFields index={i + 1} templates={templates} initial={a} />}
            {a.type === "status" && (
              <select name={`action_${i + 1}_status`} defaultValue={a.status ?? "contacted"} className="input text-sm">
                {AUTO_STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
              </select>
            )}
            {a.type === "assign" && (
              <select name={`action_${i + 1}_user`} defaultValue={a.user_id ?? members[0]?.id} className="input text-sm">
                {members.map((m) => <option key={m.id} value={m.id}>{m.label}</option>)}
              </select>
            )}
          </div>
        ))}
      </fieldset>

      {state?.error && <p className="text-sm text-bad">{state.error}</p>}
      {state?.ok && <p className="text-sm text-good">{state.message}</p>}
      <div className="flex gap-2">
        <button disabled={pending} className="btn btn-primary">{pending ? "Enregistrement…" : "Enregistrer"}</button>
        <button type="button" onClick={onClose} className="btn btn-ghost">Fermer</button>
      </div>
    </form>
  );
}

function TemplateFields({ index, templates, initial }: { index: number; templates: Tpl[]; initial?: { template_id?: string; variables?: { field: string; text?: string }[] } }) {
  const [id, setId] = useState(initial?.template_id || templates[0]?.id || "");
  const t = templates.find((x) => x.id === id);
  if (!templates.length) return <p className="text-xs text-bad">Aucun modèle approuvé : créez-en un dans l&apos;onglet Modèles.</p>;
  return (
    <div className="space-y-2">
      <select name={`action_${index}_template`} value={id} onChange={(e) => setId(e.target.value)} className="input text-sm">
        {templates.map((x) => <option key={x.id} value={x.id}>{x.name} ({x.language})</option>)}
      </select>
      {Array.from({ length: t?.var_count ?? 0 }, (_, k) => (
        <VarField key={`${id}-${k}`} name={`action_${index}_var_${k + 1}`} n={k + 1} initial={initial?.variables?.[k]} />
      ))}
    </div>
  );
}

function VarField({ name, n, initial }: { name: string; n: number; initial?: { field: string; text?: string } }) {
  const [field, setField] = useState(initial?.field ?? (["prenom", "nom", "expediteur"][n - 1] ?? "nom"));
  return (
    <div className="flex flex-wrap items-center gap-2">
      <span className="w-10 font-mono text-xs text-muted">{`{{${n}}}`}</span>
      <select name={name} value={field} onChange={(e) => setField(e.target.value)} className="input w-auto text-sm">
        {VAR_FIELDS.map((v) => <option key={v.key} value={v.key}>{v.label}</option>)}
      </select>
      {field === "texte" && <input name={`${name}_text`} defaultValue={initial?.text ?? ""} className="input min-w-0 flex-1 text-sm" maxLength={200} />}
    </div>
  );
}

export function AutomationRowActions({ id, active, name }: { id: string; active: boolean; name: string }) {
  const [pending, start] = useTransition();
  return (
    <span className="flex items-center gap-3 text-xs">
      <label className="flex items-center gap-1.5 font-medium">
        <input type="checkbox" checked={active} disabled={pending} onChange={(e) => start(() => toggleWaAutomation(id, e.target.checked))} className="accent-[var(--color-cta)]" /> Active
      </label>
      <button type="button" disabled={pending} onClick={() => confirm(`Supprimer « ${name} » ?`) && start(() => deleteWaAutomation(id))} className="font-medium text-muted hover:text-bad">Supprimer</button>
    </span>
  );
}
