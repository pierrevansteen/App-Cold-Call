"use client";
import { useActionState, useState, useTransition } from "react";
import { connectOsm, removeMapsSource, saveGooglePlaces, saveMapsConnector, saveMapsSourceOrder } from "@/app/maps-actions";
import { CONNECTORS, DEFAULT_ORDER, DISCOVERY_LABEL, DISCOVERY_PROVIDERS, type ConnectorId, type DiscoveryProvider } from "@/lib/prospects/maps/connectors-meta";
import { MAPS_COUNTRIES, type MapsCountry } from "@/lib/prospects/maps/zones";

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
            Plafonné à {status?.limit ?? 900} requêtes par mois pour rester dans la tranche gratuite de Google. Sa place dans la découverte se règle dans « Priorité des connecteurs ».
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

/** Connecteur Maps à clé API (offre gratuite), avec la consommation du mois. */
export function ConnectorCard({ id, status, admin }: { id: ConnectorId; status: Status["connectors"][ConnectorId]; admin: boolean }) {
  const def = CONNECTORS[id];
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveMapsConnector, null);
  const [removing, startRemove] = useTransition();
  const on = !!status || !!state?.ok;
  const failing = !!status?.lastError && (!status.lastOkAt || (status.lastErrorAt ?? "") > status.lastOkAt);
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">{def.label}</div>
          <div className="text-xs text-muted">
            {def.discovery ? "Découverte d'établissements Google Maps absents d'OpenStreetMap. " : ""}
            {def.keyHelp} Plafonné à {def.monthly.toLocaleString("fr-FR")} {def.unit} par mois, étalés sur le mois ; la recherche reprend le 1er du mois suivant quand le quota est atteint.
          </div>
          {status && (
            <p className={`mt-1 text-xs ${failing ? "text-bad" : "text-muted"}`}>
              Ce mois-ci : {status.used.toLocaleString("fr-FR")} / {status.limit.toLocaleString("fr-FR")} {def.unit}.
              {failing && ` Dernière erreur (${when(status.lastErrorAt)}) : ${status.lastError}`}
            </p>
          )}
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {on && <span className={`chip ${failing ? "bg-bad-bg text-bad" : "bg-good-bg text-good"}`}>{failing ? "En erreur" : "Connecté"}</span>}
          {admin ? (
            <>
              <button onClick={() => setOpen(!open)} className={`btn ${on ? "btn-ghost" : "btn-primary"} shrink-0`}>{open ? "Fermer" : on ? "Changer la clé" : "Connecter"}</button>
              {on && <button disabled={removing} onClick={() => confirm(`Déconnecter ${def.label} ?`) && startRemove(() => removeMapsSource(id))} className="text-xs text-muted hover:text-bad">Déconnecter</button>}
            </>
          ) : (
            !on && <span className="chip shrink-0 bg-soft text-muted">Admin requis</span>
          )}
        </div>
      </div>
      {open && admin && (
        <form action={action} className="mt-4 space-y-3">
          <input type="hidden" name="connector" value={id} />
          <label className="block space-y-1">
            <span className="label">Clé API</span>
            <input name="api_key" type="password" required autoComplete="off" className="input" />
          </label>
          <p className="text-xs text-muted">
            Créez un compte gratuit, puis copiez la clé :{" "}
            <a href={def.site} target="_blank" rel="noreferrer" className="text-cta underline">{def.site.replace(/^https:\/\//, "")}</a>
          </p>
          {state?.error && <p className="text-sm text-bad">{state.error}</p>}
          <button disabled={pending} className="btn btn-primary">{pending ? "Vérification…" : "Tester et enregistrer"}</button>
        </form>
      )}
      {state?.ok && <p className="mt-2 text-xs text-good">{state.message}</p>}
    </div>
  );
}

/** Ordre et sélection des sources : OpenStreetMap (toujours en premier) puis les connecteurs, dans l'ordre choisi. */
export type SourceSelection = { osm: boolean; list: DiscoveryProvider[] };

/** Réglage enregistré (["osm", "serpapi", …]) → sélection ; absent = tout, dans l'ordre par défaut. */
export function toSelection(order: string[] | null | undefined): SourceSelection {
  if (!order) return { osm: true, list: DEFAULT_ORDER };
  return { osm: order.includes("osm"), list: order.filter((p): p is DiscoveryProvider => DISCOVERY_PROVIDERS.includes(p as DiscoveryProvider)) };
}
export const fromSelection = (s: SourceSelection) => [...(s.osm ? ["osm"] : []), ...s.list];

/** Liste ordonnée de sources avec cases à cocher et flèches (pays ou liste). */
export function SourceOrderEditor({ value, onChange, connected, disabled }: { value: SourceSelection; onChange: (v: SourceSelection) => void; connected: DiscoveryProvider[]; disabled?: boolean }) {
  const off = DISCOVERY_PROVIDERS.filter((p) => !value.list.includes(p));
  const move = (p: DiscoveryProvider, dir: -1 | 1) => {
    const l = [...value.list];
    const i = l.indexOf(p);
    const j = i + dir;
    if (i < 0 || j < 0 || j >= l.length) return;
    [l[i], l[j]] = [l[j], l[i]];
    onChange({ ...value, list: l });
  };
  const toggle = (p: DiscoveryProvider) => onChange({ ...value, list: value.list.includes(p) ? value.list.filter((x) => x !== p) : [...value.list, p] });
  return (
    <ol className="space-y-1.5">
      <li className={`flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm ${value.osm ? "" : "opacity-60"}`}>
        <input type="checkbox" checked={value.osm} disabled={disabled} onChange={() => onChange({ ...value, osm: !value.osm })} aria-label="Utiliser OpenStreetMap" />
        <span className="w-5 text-muted">{value.osm ? 1 : "–"}</span>
        <span className="flex-1 font-medium">OpenStreetMap</span>
        <span className="chip bg-soft text-muted">toujours en premier · illimité</span>
      </li>
      {[...value.list, ...off].map((p) => {
        const on = value.list.includes(p);
        const rank = value.list.indexOf(p);
        return (
          <li key={p} className={`flex items-center gap-2 rounded-xl border border-line bg-white px-3 py-2 text-sm ${on ? "" : "opacity-60"}`}>
            <input type="checkbox" checked={on} disabled={disabled} onChange={() => toggle(p)} aria-label={`Utiliser ${DISCOVERY_LABEL[p]}`} />
            <span className="w-5 text-muted">{on ? rank + 1 + (value.osm ? 1 : 0) : "–"}</span>
            <span className="flex-1 font-medium">{DISCOVERY_LABEL[p]}</span>
            {!connected.includes(p) && <span className="chip bg-soft text-muted">non connecté</span>}
            {!disabled && on && (
              <>
                <button type="button" onClick={() => move(p, -1)} disabled={rank === 0} className="px-1 text-muted hover:text-cta disabled:opacity-30" aria-label="Monter">↑</button>
                <button type="button" onClick={() => move(p, 1)} disabled={rank === value.list.length - 1} className="px-1 text-muted hover:text-cta disabled:opacity-30" aria-label="Descendre">↓</button>
              </>
            )}
          </li>
        );
      })}
    </ol>
  );
}

/** Ordre des sources, pays par pays : ordre par défaut des listes de ce pays. */
export function SourcePriorityCard({ order, connected, admin }: { order: Status["order"]; connected: DiscoveryProvider[]; admin: boolean }) {
  const [country, setCountry] = useState<MapsCountry>("ma");
  const [edited, setEdited] = useState<Record<string, SourceSelection>>({});
  const cur = edited[country] ?? toSelection(order[country]);
  const [saving, startSave] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="font-semibold">Priorité des connecteurs par pays</div>
      <p className="text-xs text-muted">
        Ordre utilisé par défaut par les listes de ce pays (une liste peut avoir le sien : Réglages › Listes). OpenStreetMap passe toujours en premier (gratuit et sans limite).
        Ensuite, chaque recherche (zone × catégorie) est faite par le premier connecteur de la liste : quand il a atteint son quota (du jour ou du mois) ou ne répond pas,
        le suivant prend le relais, et ainsi de suite. Décochez une source pour ne pas l&apos;utiliser.
      </p>
      <div className="mt-3 flex flex-wrap gap-2">
        {(Object.keys(MAPS_COUNTRIES) as MapsCountry[]).map((c) => (
          <button key={c} type="button" onClick={() => setCountry(c)} className={`chip border px-3 py-1.5 text-sm ${country === c ? "border-cta bg-soft text-cta" : "border-line bg-white text-ink-2"}`}>
            {MAPS_COUNTRIES[c].label}
            {order[c] ? " •" : ""}
          </button>
        ))}
      </div>
      <div className="mt-3">
        <SourceOrderEditor
          value={cur}
          connected={connected}
          disabled={!admin}
          onChange={(v) => {
            setEdited({ ...edited, [country]: v });
            setMsg(null);
          }}
        />
      </div>
      {admin && (
        <div className="mt-3 flex items-center gap-3">
          <button
            disabled={saving}
            onClick={() =>
              startSave(async () => {
                const r = await saveMapsSourceOrder(country, fromSelection(cur));
                setMsg(r?.error ?? `Ordre enregistré pour : ${MAPS_COUNTRIES[country].label}.`);
              })
            }
            className="btn btn-primary"
          >
            {saving ? "Enregistrement…" : `Enregistrer pour ${MAPS_COUNTRIES[country].label}`}
          </button>
          {msg && <span className="text-xs text-muted">{msg}</span>}
        </div>
      )}
    </div>
  );
}
