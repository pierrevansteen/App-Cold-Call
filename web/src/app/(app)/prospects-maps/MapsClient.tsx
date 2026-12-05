"use client";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useMemo, useState } from "react";
import { addMapsProspect, refreshMapsLists } from "@/app/maps-actions";
import { Modal, ProspectStatusSelect } from "@/components/ProspectStatus";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { CONTACT_COUNTRIES, MAPS_ORIGINS } from "@/lib/prospects/maps/origins";
import { REQUIRED_FEEDBACK, STATUSES } from "@/lib/prospects/taxonomy";

/** Statut d'un établissement, modifiable directement dans le tableau (signal / objection demandé pour Démo / Perdu). */
export function MapsStatusSelect({ id, status }: { id: string; status: string }) {
  return <ProspectStatusSelect source="maps" id={id} status={status} className="input h-8 w-auto py-0 text-sm font-semibold" />;
}

/** « Mettre à jour maintenant » : relance les listes Maps en arrière-plan, puis recharge la page à intervalles. */
export function MapsRefreshButton({ listId, label = "Mettre à jour maintenant", className = "btn btn-ghost h-9 py-0" }: { listId?: string; label?: string; className?: string }) {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "running" | "error">("idle");
  const [error, setError] = useState<string | null>(null);
  const run = async () => {
    setState("running");
    const r = await refreshMapsLists(listId).catch(() => ({ error: "Échec" }));
    if (r?.error) {
      setError(r.error);
      return setState("error");
    }
    let n = 0;
    const t = setInterval(() => {
      router.refresh();
      if (++n >= 10) {
        clearInterval(t);
        setState("idle");
      }
    }, 30_000);
  };
  return (
    <button onClick={run} disabled={state === "running"} className={className} title={error ?? "Les listes Maps sont aussi relancées automatiquement chaque semaine"}>
      {state === "running" ? "Recherche en cours… (quelques minutes)" : state === "error" ? "Échec, réessayer" : label}
    </button>
  );
}

/** « + Ajouter un contact » : saisie manuelle d'un établissement dans Prospects - Maps. */
export function AddMapsProspectButton({ lists, defaultListId }: { lists: { id: string; name: string; country: string }[]; defaultListId?: string }) {
  const [open, setOpen] = useState(false);
  const [key, setKey] = useState(0); // remet le formulaire à zéro à chaque ouverture
  return (
    <>
      <button type="button" onClick={() => { setKey((k) => k + 1); setOpen(true); }} className="btn btn-primary h-9 py-0">
        + Ajouter un contact
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title="Ajouter un contact">
        <AddMapsProspectForm key={key} lists={lists} defaultListId={defaultListId} onDone={() => setOpen(false)} />
      </Modal>
    </>
  );
}

function AddMapsProspectForm({ lists, defaultListId, onDone }: { lists: { id: string; name: string; country: string }[]; defaultListId?: string; onDone: () => void }) {
  const [state, action, pending] = useActionState(addMapsProspect, null);
  const [listId, setListId] = useState(defaultListId ?? "");
  const [country, setCountry] = useState<string>(lists.find((l) => l.id === defaultListId)?.country ?? lists[0]?.country ?? "be");
  useEffect(() => {
    if (state?.ok) onDone();
  }, [state, onDone]);
  // Catégories groupées comme dans Google Maps
  const groups = useMemo(() => {
    const g: Record<string, [string, string][]> = {};
    for (const [k, c] of Object.entries(MAPS_CATEGORIES)) (g[c.group] ??= []).push([k, c.label]);
    return Object.entries(g);
  }, []);
  return (
    <form action={action} className="mt-4 space-y-3">
      <label className="block space-y-1">
        <span className="label">Nom société *</span>
        <input name="name" required autoFocus className="input" placeholder="Ex. Brasserie du Marché" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="label">Catégorie</span>
          <select name="category" defaultValue="" className="input">
            <option value="">—</option>
            {groups.map(([group, items]) => (
              <optgroup key={group} label={group}>
                {items.map(([k, label]) => <option key={k} value={k}>{label}</option>)}
              </optgroup>
            ))}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="label">Liste</span>
          <select
            name="list_id"
            value={listId}
            onChange={(e) => {
              setListId(e.target.value);
              const c = lists.find((l) => l.id === e.target.value)?.country;
              if (c) setCountry(c);
            }}
            className="input"
          >
            <option value="">Aucune liste</option>
            {lists.map((l) => <option key={l.id} value={l.id}>{l.name}</option>)}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="label">N° téléphone</span>
          <input name="phone" type="tel" className="input" placeholder="+32 …" />
        </label>
        <label className="block space-y-1">
          <span className="label">E-mail</span>
          <input name="email" type="email" className="input" placeholder="contact@…" />
        </label>
      </div>
      <label className="block space-y-1">
        <span className="label">Site web</span>
        <input name="website" className="input" placeholder="www.exemple.be" />
      </label>
      <label className="block space-y-1">
        <span className="label">Adresse</span>
        <input name="address" className="input" placeholder="Rue et numéro" />
      </label>
      <div className="grid gap-3 sm:grid-cols-[7rem_1fr_9rem]">
        <label className="block space-y-1">
          <span className="label">Code postal</span>
          <input name="postcode" className="input" />
        </label>
        <label className="block space-y-1">
          <span className="label">Commune</span>
          <input name="city" className="input" />
        </label>
        <label className="block space-y-1">
          <span className="label">Pays</span>
          <select name="country" value={country} onChange={(e) => setCountry(e.target.value)} className="input">
            {CONTACT_COUNTRIES.map((c) => <option key={c.key} value={c.key}>{c.label}</option>)}
          </select>
        </label>
      </div>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="block space-y-1">
          <span className="label">Source</span>
          <select name="origin" defaultValue="autre" className="input">
            {MAPS_ORIGINS.map((o) => <option key={o.key} value={o.key}>{o.label}</option>)}
          </select>
        </label>
        <label className="block space-y-1">
          <span className="label">Statut</span>
          <select name="status" defaultValue="new" className="input">
            {STATUSES.filter((s) => !REQUIRED_FEEDBACK[s.key]).map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
          </select>
        </label>
      </div>
      {state?.error && <p className="rounded-xl bg-bad-bg p-2.5 text-sm text-bad">{state.error}</p>}
      <div className="flex justify-end gap-2 pt-1">
        <button type="button" onClick={onDone} className="btn btn-ghost">Annuler</button>
        <button disabled={pending} className="btn btn-primary">{pending ? "Ajout…" : "Ajouter"}</button>
      </div>
    </form>
  );
}
