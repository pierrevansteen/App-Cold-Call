"use client";
import { useActionState, useState, useTransition } from "react";
import { connectOsm, removeMapsSource, saveGooglePlaces } from "@/app/maps-actions";

type Status = import("@/lib/prospects/maps/data").MapsSourceStatus;
const when = (d: string | null) => (d ? new Date(d).toLocaleString("fr-BE", { dateStyle: "short", timeStyle: "short" }) : "");

/** OpenStreetMap : source par défaut des listes Maps, toujours active (aucune clé, aucun compte nécessaire). */
export function OsmCard({ status, admin }: { status: Status["osm"]; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(connectOsm, null);
  const failing = !!status.lastError && (!status.lastOkAt || (status.lastErrorAt ?? "") > status.lastOkAt);
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">OpenStreetMap</div>
          <div className="text-xs text-muted">
            Source par défaut des listes Maps : établissements par catégorie et par région, avec téléphone, site et e-mail quand ils sont publiés.
            Gratuit, sans clé ni compte : les données se lisent librement (un identifiant client OpenStreetMap ne sert qu&apos;à modifier la carte, il n&apos;est pas utile ici).
          </div>
          {failing ? (
            <p className="mt-1 text-xs text-bad">Dernière erreur ({when(status.lastErrorAt)}) : {status.lastError}. Google Places prend le relais s&apos;il est connecté.</p>
          ) : status.lastOkAt ? (
            <p className="mt-1 text-xs text-good">Dernière recherche réussie : {when(status.lastOkAt)}.</p>
          ) : null}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          <span className={`chip ${failing ? "bg-bad-bg text-bad" : "bg-good-bg text-good"}`}>{failing ? "En erreur" : "Actif"}</span>
          {admin && <button onClick={() => setOpen(!open)} className="btn btn-ghost shrink-0">{open ? "Fermer" : "Tester"}</button>}
        </div>
      </div>
      {open && admin && (
        <form action={action} className="mt-4 space-y-3">
          <label className="block space-y-1">
            <span className="label">Serveur Overpass dédié (facultatif)</span>
            <input name="endpoint" defaultValue={status.endpoint ?? ""} placeholder="Laisser vide : serveurs publics gratuits" className="input" />
            <span className="block text-xs text-muted">À remplir seulement si vous louez votre propre serveur Overpass (des dizaines de listes ou de très grandes régions). Sinon, laissez vide.</span>
          </label>
          {state?.error && <p className="text-sm text-bad">{state.error}</p>}
          {state?.ok && <p className="text-sm text-good">{state.message}</p>}
          <button disabled={pending} className="btn btn-primary">{pending ? "Test en cours… (jusqu'à une minute)" : "Tester OpenStreetMap"}</button>
        </form>
      )}
    </div>
  );
}

/** Google Places : secours payant à l'usage pour les téléphones manquants (et découverte optionnelle). */
export function GooglePlacesCard({ status, admin }: { status: Status["google"]; admin: boolean }) {
  const connected = !!status;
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
            Dernier recours des listes Maps : téléphone et site des établissements que ni OpenStreetMap ni leur site n&apos;ont donnés, puis établissements absents d&apos;OpenStreetMap. Prend aussi le relais si OpenStreetMap ne répond plus.
            Plafonné à {status?.limit ?? 900} requêtes par mois pour rester dans la tranche gratuite de Google.
          </div>
          {status && (
            <p className={`mt-1 text-xs ${status.lastError ? "text-bad" : "text-muted"}`}>
              Ce mois-ci : {status.used} / {status.limit} requêtes.
              {status.lastError && ` Dernière erreur (${when(status.lastErrorAt)}) : ${status.lastError}`}
            </p>
          )}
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
