"use client";
import { useActionState, useState, useTransition } from "react";
import { createWaTemplate, deleteWaTemplate, syncWaTemplates } from "@/app/whatsapp-campaign-actions";
import { templateVarCount, toTemplateName } from "@/lib/whatsapp/util";

export function SyncTemplatesButton() {
  const [pending, start] = useTransition();
  const [info, setInfo] = useState<string | null>(null);
  return (
    <span className="flex items-center gap-2">
      {info && <span className="text-xs text-muted">{info}</span>}
      <button type="button" disabled={pending} onClick={() =>
          start(async () => {
            const r = await syncWaTemplates();
            setInfo(r?.error ?? r?.message ?? null);
          })
        } className="btn btn-ghost h-9 py-0 text-sm">
        {pending ? "Synchronisation…" : "Synchroniser avec Meta"}
      </button>
    </span>
  );
}

export function DeleteTemplateButton({ id, name }: { id: string; name: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <span className="text-xs">
      <button
        type="button"
        disabled={pending}
        onClick={() => confirm(`Supprimer le modèle « ${name} » chez Meta ? Il ne pourra plus être utilisé.`) && start(async () => setError((await deleteWaTemplate(id))?.error ?? null))}
        className="font-medium text-muted hover:text-bad"
      >
        Supprimer
      </button>
      {error && <span className="ml-2 text-bad">{error}</span>}
    </span>
  );
}

const LANGS = [
  { key: "fr", label: "Français" },
  { key: "nl", label: "Néerlandais" },
  { key: "en", label: "Anglais" },
  { key: "ar", label: "Arabe" },
  { key: "es", label: "Espagnol" },
  { key: "de", label: "Allemand" },
];

/** Nouveau modèle, soumis à Meta pour validation. */
export function TemplateForm({ numbers }: { numbers: { id: string; label: string }[] }) {
  const [state, action, pending] = useActionState(createWaTemplate, null);
  const [body, setBody] = useState("Bonjour {{1}}, je suis {{2}} de FLUGIA. ");
  const [name, setName] = useState("");
  const count = templateVarCount(body);
  return (
    <form action={action} className="space-y-4">
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="label">Nom du modèle</span>
          <input name="name" value={name} onChange={(e) => setName(e.target.value)} placeholder="premier_contact_restaurants" className="input font-mono text-sm" required />
          {name && <span className="block text-xs text-muted">Enregistré sous : {toTemplateName(name) || "—"}</span>}
        </label>
        <label className="block space-y-1">
          <span className="label">Compte WhatsApp Business (via le numéro)</span>
          <select name="number_id" className="input text-sm">
            {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="label">Catégorie</span>
          <select name="category" className="input text-sm" defaultValue="MARKETING">
            <option value="MARKETING">Marketing (prospection, relance, offre)</option>
            <option value="UTILITY">Service (confirmation de RDV, suivi d&apos;un échange en cours)</option>
          </select>
        </label>
        <label className="block space-y-1">
          <span className="label">Langue</span>
          <select name="language" className="input text-sm" defaultValue="fr">
            {LANGS.map((l) => <option key={l.key} value={l.key}>{l.label}</option>)}
          </select>
        </label>
      </div>
      <label className="block space-y-1">
        <span className="label">Titre <span className="font-normal text-muted">(facultatif, 60 caractères)</span></span>
        <input name="header" maxLength={60} className="input text-sm" />
      </label>
      <label className="block space-y-1">
        <span className="label">Message</span>
        <span className="block text-xs text-muted">Variables : {"{{1}}"}, {"{{2}}"}… (prénom, nom de l&apos;établissement, ville…). Ni au tout début ni à la toute fin du message.</span>
        <textarea name="body" value={body} onChange={(e) => setBody(e.target.value)} rows={6} maxLength={1024} className="input text-sm" required />
        <span className="block text-right text-xs text-muted">{body.length} / 1 024</span>
      </label>
      {count > 0 && (
        <fieldset className="space-y-2 rounded-xl bg-softer p-3">
          <legend className="label">Exemples pour la validation Meta</legend>
          <div className="grid gap-2 sm:grid-cols-2">
            {Array.from({ length: count }, (_, i) => (
              <input key={i} name={`example_${i + 1}`} placeholder={`{{${i + 1}}} : ex. ${["Léa", "Pierre", "Bruxelles", "Chez Léa"][i] ?? "valeur"}`} className="input text-sm" />
            ))}
          </div>
        </fieldset>
      )}
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="label">Pied de message <span className="font-normal text-muted">(facultatif)</span></span>
          <input name="footer" maxLength={60} placeholder="Répondez STOP pour ne plus être contacté" className="input text-sm" />
        </label>
        <label className="block space-y-1">
          <span className="label">Boutons de réponse rapide <span className="font-normal text-muted">(un par ligne, 3 max.)</span></span>
          <textarea name="quick_replies" rows={3} placeholder={"Oui, appelez-moi\nPlus tard\nPas intéressé"} className="input text-sm" />
        </label>
      </div>
      {state?.error && <p className="text-sm text-bad">{state.error}</p>}
      {state?.ok && <p className="text-sm text-good">{state.message}</p>}
      <button disabled={pending} className="btn btn-primary">{pending ? "Envoi à Meta…" : "Soumettre à Meta"}</button>
    </form>
  );
}
