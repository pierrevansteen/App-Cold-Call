"use client";
import { useActionState, useState, useTransition } from "react";
import { removeProspectSource, saveProspectSource } from "@/app/prospects-actions";
import { JoobleCard } from "./JoobleCard";
import { ApifyCard } from "./ApifyCard";
import { ConnectorCard, GooglePlacesCard, OsmCard, SourcePriorityCard } from "./MapsSourceCards";
import { CONNECTORS, type ConnectorId, type DiscoveryProvider } from "@/lib/prospects/maps/connectors-meta";

type Provider = "france_travail" | "adzuna" | "lusha";

const META: Record<Provider, { name: string; desc: string; fields: { name: string; label: string; secret?: boolean }[]; help: React.ReactNode }> = {
  france_travail: {
    name: "France Travail",
    desc: "Offres d'emploi publiées en France, avec secteur, taille d'entreprise et parfois le contact du recruteur. Gratuit.",
    fields: [
      { name: "client_id", label: "Identifiant client" },
      { name: "client_secret", label: "Clé secrète", secret: true },
    ],
    help: (
      <>Créez un compte sur <a className="text-cta underline" href="https://francetravail.io" target="_blank" rel="noreferrer">francetravail.io</a>, une application, puis ajoutez-y l&apos;API « Offres d&apos;emploi v2 ».</>
    ),
  },
  adzuna: {
    name: "Adzuna",
    desc: "Offres d'emploi en Belgique, en France et en Suisse (agrège la plupart des sites d'emploi). Gratuit jusqu'à 250 recherches par jour.",
    fields: [
      { name: "app_id", label: "App ID" },
      { name: "app_key", label: "App Key", secret: true },
    ],
    help: (
      <>Inscrivez-vous sur <a className="text-cta underline" href="https://developer.adzuna.com" target="_blank" rel="noreferrer">developer.adzuna.com</a> : l&apos;App ID et la clé sont affichés dans votre tableau de bord.</>
    ),
  },
  lusha: {
    name: "Lusha",
    desc: "Trouve les personnes RH et de direction de chaque entreprise, puis révèle leur email et leur téléphone direct (crédits Lusha).",
    fields: [{ name: "api_key", label: "Clé API", secret: true }],
    help: <>Dans Lusha : Settings › API. L&apos;API v3 doit être activée sur votre compte.</>,
  },
};

function SourceCard({ provider, connected, admin }: { provider: Provider; connected: boolean; admin: boolean }) {
  const m = META[provider];
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(saveProspectSource.bind(null, provider), null);
  const [removing, startRemove] = useTransition();
  const isOn = connected || state?.ok;
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">{m.name}</div>
          <div className="text-xs text-muted">{m.desc}</div>
        </div>
        {isOn ? (
          <div className="flex shrink-0 items-center gap-2">
            <span className="chip bg-good-bg text-good">Connecté</span>
            {admin && (
              <button disabled={removing} onClick={() => confirm(`Déconnecter ${m.name} ?`) && startRemove(() => removeProspectSource(provider))} className="text-xs text-muted hover:text-bad">
                Déconnecter
              </button>
            )}
          </div>
        ) : admin ? (
          <button onClick={() => setOpen(!open)} className="btn btn-primary shrink-0">{open ? "Fermer" : "Connecter"}</button>
        ) : (
          <span className="chip shrink-0 bg-soft text-muted">Admin requis</span>
        )}
      </div>
      {open && !isOn && (
        <form action={action} className="mt-4 grid gap-3 sm:grid-cols-2">
          {m.fields.map((f) => (
            <label key={f.name} className={`space-y-1 ${m.fields.length === 1 ? "sm:col-span-2" : ""}`}>
              <span className="label">{f.label}</span>
              <input name={f.name} type={f.secret ? "password" : "text"} required autoComplete="off" className="input" />
            </label>
          ))}
          <p className="text-xs text-muted sm:col-span-2">{m.help}</p>
          {state?.error && <p className="text-sm text-bad sm:col-span-2">{state.error}</p>}
          <div className="sm:col-span-2">
            <button disabled={pending} className="btn btn-primary">{pending ? "Vérification…" : "Tester et enregistrer"}</button>
          </div>
        </form>
      )}
    </div>
  );
}

export function ProspectSources({ connected, admin, jooble, maps }: { connected: string[]; admin: boolean; jooble: { country: string; used: number }[]; maps: import("@/lib/prospects/maps/data").MapsSourceStatus }) {
  return (
    <div className="space-y-3">
      {(Object.keys(META) as Provider[]).map((p) => (
        <div key={p} className="space-y-3">
          <SourceCard provider={p} connected={connected.includes(p)} admin={admin} />
          {p === "adzuna" && <JoobleCard status={jooble} admin={admin} />}
        </div>
      ))}
      <div className="px-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">Listes Maps</div>
      <OsmCard status={maps.osm} admin={admin} />
      <GooglePlacesCard status={maps.google} admin={admin} />
      {(Object.keys(CONNECTORS) as ConnectorId[]).map((id) => <ConnectorCard key={id} id={id} status={maps.connectors[id]} admin={admin} />)}
      <SourcePriorityCard
        order={maps.order}
        admin={admin}
        connected={[...(maps.google ? (["google_places"] as DiscoveryProvider[]) : []), ...(Object.keys(maps.connectors) as ConnectorId[]).filter((id) => maps.connectors[id] && CONNECTORS[id].discovery).map((id) => id as DiscoveryProvider)]}
      />
      <div className="px-1 pt-3 text-xs font-semibold uppercase tracking-wide text-muted">Prospects - Facebook</div>
      <ApifyCard connected={connected.includes("apify")} admin={admin} />
    </div>
  );
}
