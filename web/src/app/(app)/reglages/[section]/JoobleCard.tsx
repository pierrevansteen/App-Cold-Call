"use client";
import { useActionState, useState, useTransition } from "react";
import { removeJoobleKey, saveJoobleKey } from "@/app/prospects-actions";

const COUNTRIES = [
  { code: "fr", label: "France" },
  { code: "be", label: "Belgique" },
  { code: "ch", label: "Suisse" },
  { code: "lu", label: "Luxembourg" },
] as const;
const LIMIT = 100;

type Status = { country: string; used: number }[];

function CountryRow({ code, label, used, connected, admin }: { code: string; label: string; used: number; connected: boolean; admin: boolean }) {
  const [state, action, pending] = useActionState(saveJoobleKey.bind(null, code), null);
  const [removing, startRemove] = useTransition();
  return (
    <div className="rounded-xl bg-softer p-3">
      <div className="flex flex-wrap items-center justify-between gap-2">
        <span className="text-sm font-semibold">{label}</span>
        {connected && (
          <span className="flex items-center gap-3 text-xs text-muted">
            <span className="chip bg-good-bg text-good">Connecté</span>
            {used}/{LIMIT} requêtes aujourd&apos;hui
            {admin && (
              <button type="button" disabled={removing} onClick={() => confirm(`Supprimer la clé Jooble ${label} ?`) && startRemove(() => removeJoobleKey(code))} className="hover:text-bad">
                Supprimer la clé
              </button>
            )}
          </span>
        )}
      </div>
      {admin && (
        <form action={action} className="mt-2 flex flex-wrap gap-2">
          <input name="api_key" type="password" required autoComplete="off" placeholder={connected ? "Nouvelle clé (pour remplacer)" : "Clé API"} className="input min-w-0 flex-1" />
          <button disabled={pending} className="btn btn-primary shrink-0 disabled:opacity-50">{pending ? "Vérification…" : "Tester et enregistrer"}</button>
        </form>
      )}
      <p className="mt-1 text-xs text-muted">
        Clé demandée sur{" "}
        <a className="text-cta underline" href={`https://${code}.jooble.org/api/about`} target="_blank" rel="noreferrer">{code}.jooble.org/api/about</a>
        {" "}: elle ne fonctionne que pour ce pays.
      </p>
      {state?.error && <p className="mt-1 text-xs text-bad">{state.error}</p>}
      {state?.ok && <p className="mt-1 text-xs text-good">{state.message}</p>}
    </div>
  );
}

/** Jooble : une clé gratuite par pays, 100 recherches par jour et par clé. */
export function JoobleCard({ status, admin }: { status: Status; admin: boolean }) {
  const [open, setOpen] = useState(false);
  const connected = status.map((s) => s.country);
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex items-center justify-between gap-3">
        <div>
          <div className="font-semibold">Jooble</div>
          <div className="text-xs text-muted">
            Agrégateur d&apos;offres d&apos;emploi (StepStone, Michael Page, Ouest-France Emploi…) en France, Belgique, Suisse et Luxembourg. Une clé gratuite par pays, 100 recherches par jour et par clé.
          </div>
        </div>
        <div className="flex shrink-0 items-center gap-2">
          {connected.length > 0 && <span className="chip bg-good-bg text-good">Connecté · {connected.map((c) => c.toUpperCase()).join(" · ")}</span>}
          {admin ? (
            <button onClick={() => setOpen(!open)} className={`btn shrink-0 ${connected.length ? "btn-ghost" : "btn-primary"}`}>{open ? "Fermer" : connected.length ? "Gérer" : "Connecter"}</button>
          ) : (
            !connected.length && <span className="chip shrink-0 bg-soft text-muted">Admin requis</span>
          )}
        </div>
      </div>
      {open && (
        <div className="mt-4 space-y-3">
          {COUNTRIES.map((c) => {
            const s = status.find((x) => x.country === c.code);
            return <CountryRow key={c.code} code={c.code} label={c.label} used={s?.used ?? 0} connected={!!s} admin={admin} />;
          })}
        </div>
      )}
    </div>
  );
}
