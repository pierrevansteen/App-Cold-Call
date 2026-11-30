"use client";
import { useActionState, useState, useTransition } from "react";
import { removeOdoo, saveOdoo } from "@/app/actions";

export function OdooCard({ connected, label, admin }: { connected: boolean; label: string | null; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveOdoo, null);
  const [removing, startRemove] = useTransition();
  const isOn = connected || state?.ok;

  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">Odoo</div>
          <div className="text-xs text-muted">
            {isOn
              ? `Connecté · ${label ?? ""}`
              : "Une note de résumé est ajoutée sur l'opportunité CRM ou le contact après chaque appel. Odoo 14 ou plus récent."}
          </div>
        </div>
        {isOn ? (
          <div className="flex items-center gap-2">
            <span className="chip bg-good-bg text-good">Connecté</span>
            {admin && (
              <button
                disabled={removing}
                onClick={() => confirm("Déconnecter Odoo ?") && startRemove(() => removeOdoo())}
                className="text-xs text-muted hover:text-bad"
              >
                Déconnecter
              </button>
            )}
          </div>
        ) : admin ? (
          <button onClick={() => setOpen(!open)} className="btn btn-primary">{open ? "Fermer" : "Connecter"}</button>
        ) : (
          <span className="chip bg-soft text-muted">Admin requis</span>
        )}
      </div>

      {open && !isOn && (
        <form action={action} className="mt-4 grid gap-3 sm:grid-cols-2">
          <label className="space-y-1 sm:col-span-2">
            <span className="label">Adresse d&apos;Odoo</span>
            <input name="url" required placeholder="https://votre-societe.odoo.com" className="input" />
          </label>
          <label className="space-y-1">
            <span className="label">Base de données</span>
            <input name="db" required placeholder="votre-societe" className="input" />
            <span className="block text-xs text-muted">Sur Odoo Online, c&apos;est le début de l&apos;adresse.</span>
          </label>
          <label className="space-y-1">
            <span className="label">Email de connexion Odoo</span>
            <input name="login" type="email" required className="input" />
          </label>
          <label className="space-y-1 sm:col-span-2">
            <span className="label">Clé API</span>
            <input name="apiKey" type="password" required autoComplete="off" className="input" />
            <span className="block text-xs text-muted">
              Dans Odoo : votre avatar › Mon profil (Préférences) › Sécurité du compte › Nouvelle clé API.
            </span>
          </label>
          {state?.error && <p className="text-sm text-bad sm:col-span-2">{state.error}</p>}
          <div className="sm:col-span-2">
            <button disabled={pending} className="btn btn-primary">{pending ? "Test de la connexion…" : "Tester et enregistrer"}</button>
          </div>
        </form>
      )}
    </div>
  );
}
