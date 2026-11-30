"use client";
import { useActionState, useState, useTransition } from "react";
import { connectOsm, removeMapsSource, saveGooglePlaces } from "@/app/maps-actions";

type OsmStatus = { endpoint: string | null; lastTest: { at: string; restaurants: number; ms: number } | null } | null;

/** OpenStreetMap : source par défaut des listes Maps, sans clé. */
export function OsmCard({ status, admin }: { status: OsmStatus; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(connectOsm, null);
  const [removing, startRemove] = useTransition();
  const on = !!status;
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">OpenStreetMap</div>
          <div className="text-xs text-muted">
            Source par défaut des listes Maps : établissements par catégorie et par région, avec téléphone, site et e-mail quand ils sont publiés. Gratuit, sans clé.
            {status?.lastTest && ` Dernier test : ${status.lastTest.restaurants.toLocaleString("fr-FR")} restaurants dans la province de Liège en ${(status.lastTest.ms / 1000).toFixed(1)} s.`}
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {on && <span className="chip bg-good-bg text-good">Connecté</span>}
          {admin ? (
            on ? (
              <>
                <button onClick={() => setOpen(!open)} className="text-xs text-muted hover:text-cta">{open ? "Fermer" : "Serveur"}</button>
                <button disabled={removing} onClick={() => confirm("Déconnecter OpenStreetMap ? Les listes Maps ne seront plus mises à jour.") && startRemove(() => removeMapsSource("osm"))} className="text-xs text-muted hover:text-bad">Déconnecter</button>
              </>
            ) : (
              <button onClick={() => setOpen(!open)} className="btn btn-primary shrink-0">{open ? "Fermer" : "Connecter"}</button>
            )
          ) : (
            !on && <span className="chip shrink-0 bg-soft text-muted">Admin requis</span>
          )}
        </div>
      </div>
      {open && admin && (
        <form action={action} className="mt-4 space-y-3">
          <label className="block space-y-1">
            <span className="label">Serveur Overpass dédié (facultatif)</span>
            <input name="endpoint" defaultValue={status?.endpoint ?? ""} placeholder="https://overpass.exemple.com/api/interpreter" className="input" />
            <span className="block text-xs text-muted">Laissez vide pour utiliser les serveurs publics (limités : prévoir un serveur dédié pour des dizaines de listes ou de très grandes régions).</span>
          </label>
          {state?.error && <p className="text-sm text-bad">{state.error}</p>}
          {state?.ok && <p className="text-sm text-good">{state.message}</p>}
          <button disabled={pending} className="btn btn-primary">{pending ? "Test en cours… (jusqu'à une minute)" : "Tester et connecter"}</button>
        </form>
      )}
    </div>
  );
}

/** Google Places : secours payant à l'usage pour les téléphones manquants (et découverte optionnelle). */
export function GooglePlacesCard({ connected, admin }: { connected: boolean; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveGooglePlaces, null);
  const [removing, startRemove] = useTransition();
  const on = connected || !!state?.ok;
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">Google Places</div>
          <div className="text-xs text-muted">
            Secours des listes Maps : téléphone et site des établissements que ni OpenStreetMap ni leur site n&apos;ont donnés. Payant au-delà du crédit gratuit mensuel de Google, plafonné à 100 appels par actualisation et 300 par nuit.
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {on && <span className="chip bg-good-bg text-good">Connecté</span>}
          {admin ? (
            on ? (
              <button disabled={removing} onClick={() => confirm("Déconnecter Google Places ?") && startRemove(() => removeMapsSource("google_places"))} className="text-xs text-muted hover:text-bad">Déconnecter</button>
            ) : (
              <button onClick={() => setOpen(!open)} className="btn btn-primary shrink-0">{open ? "Fermer" : "Connecter"}</button>
            )
          ) : (
            !on && <span className="chip shrink-0 bg-soft text-muted">Admin requis</span>
          )}
        </div>
      </div>
      {open && admin && !on && (
        <form action={action} className="mt-4 space-y-3">
          <label className="block space-y-1">
            <span className="label">Clé API</span>
            <input name="api_key" type="password" required autoComplete="off" className="input" />
          </label>
          <p className="text-xs text-muted">
            Dans Google Cloud : activez « Places API (New) », créez une clé limitée à cette API, et fixez un budget mensuel. Les coordonnées venant de Google ne doivent pas être conservées plus de 30 jours sans être rafraîchies (conditions Google).
          </p>
          {state?.error && <p className="text-sm text-bad">{state.error}</p>}
          <button disabled={pending} className="btn btn-primary">{pending ? "Vérification…" : "Tester et enregistrer"}</button>
        </form>
      )}
      {state?.ok && <p className="mt-2 text-xs text-good">{state.message}</p>}
    </div>
  );
}
