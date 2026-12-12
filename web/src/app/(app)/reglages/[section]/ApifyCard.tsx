"use client";
import { useActionState, useState, useTransition } from "react";
import { removeApifyToken, saveApifyToken } from "@/app/facebook-actions";

/** Apify : lecture des commentaires des posts Facebook publics et recherche Google des entreprises (Prospects - Facebook). */
export function ApifyCard({ connected, admin }: { connected: boolean; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveApifyToken, null);
  const [removing, startRemove] = useTransition();
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">Apify</div>
          <div className="text-xs text-muted">
            Récupère les commentaires d&apos;un post Facebook public, puis cherche le site et la page LinkedIn des entreprises. Offre gratuite : 5 $ de crédits par mois (environ 1 000 à 2 000 commentaires).
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {connected && <span className="chip bg-good-bg text-good">Connecté</span>}
          {admin ? (
            <button onClick={() => setOpen(!open)} className={`btn shrink-0 ${connected ? "btn-ghost" : "btn-primary"}`}>{open ? "Fermer" : connected ? "Gérer" : "Connecter"}</button>
          ) : (
            !connected && <span className="chip shrink-0 bg-soft text-muted">Admin requis</span>
          )}
        </div>
      </div>
      {open && admin && (
        <div className="mt-4 space-y-2">
          <form action={action} className="flex flex-wrap gap-2">
            <input name="api_key" type="password" required autoComplete="off" placeholder={connected ? "Nouveau jeton (pour remplacer)" : "Jeton API (apify_api_…)"} className="input min-w-0 flex-1" />
            <button disabled={pending} className="btn btn-primary shrink-0 disabled:opacity-50">{pending ? "Vérification…" : "Tester et enregistrer"}</button>
          </form>
          <p className="text-xs text-muted">
            Jeton personnel dans{" "}
            <a className="text-cta underline" href="https://console.apify.com/settings/integrations" target="_blank" rel="noreferrer">console.apify.com › Settings › API &amp; Integrations</a>.
          </p>
          {connected && (
            <button type="button" disabled={removing} onClick={() => confirm("Supprimer le jeton Apify ?") && startRemove(() => removeApifyToken())} className="text-xs text-muted hover:text-bad">
              Supprimer le jeton
            </button>
          )}
          {state?.error && <p className="text-xs text-bad">{state.error}</p>}
          {state?.ok && <p className="text-xs text-good">{state.message}</p>}
        </div>
      )}
    </div>
  );
}
