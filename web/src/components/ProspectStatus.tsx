"use client";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import { addProspectNote, changeProspectStatus, getFeedbackOptions, listProspectNotes, type NoteKind, type ProspectNote, type ProspectSource } from "@/app/notes-actions";
import { REQUIRED_FEEDBACK, STATUSES, STATUS_BY_KEY } from "@/lib/prospects/taxonomy";

let optionsCache: Promise<{ signals: string[]; objections: string[] }> | null = null;
const loadOptions = () => (optionsCache ??= getFeedbackOptions().catch((e) => ((optionsCache = null), Promise.reject(e))));

const KIND_LABEL: Record<NoteKind, string> = { signal: "Signal d'achat", objection: "Objection", comment: "Commentaire" };

/** Fenêtre modale (élément <dialog> natif : focus piégé, Échap pour fermer). */
export function Modal({ open, onClose, title, children }: { open: boolean; onClose: () => void; title: string; children: React.ReactNode }) {
  const ref = useRef<HTMLDialogElement>(null);
  useEffect(() => {
    const d = ref.current;
    if (!d) return;
    if (open && !d.open) d.showModal();
    if (!open && d.open) d.close();
  }, [open]);
  return (
    <dialog ref={ref} onClose={onClose} onClick={(e) => e.target === ref.current && onClose()} className="m-auto w-[min(92vw,30rem)] rounded-2xl border border-line bg-white p-0 text-ink shadow-xl backdrop:bg-black/30">
      <div className="p-5">
        <div className="flex items-start justify-between gap-3">
          <h2 className="text-base font-bold">{title}</h2>
          <button type="button" onClick={onClose} className="text-muted hover:text-ink" aria-label="Fermer">✕</button>
        </div>
        {open && children}
      </div>
    </dialog>
  );
}

/** Saisie du signal d'achat (Démo) ou de l'objection (Perdu), + commentaire facultatif. */
function FeedbackForm({ needs, to, onSubmit, onCancel }: { needs: "signal" | "objection"; to: string; onSubmit: (f: { label: string; comment: string }) => Promise<string | null>; onCancel: () => void }) {
  const [opts, setOpts] = useState<string[] | null>(null);
  const [label, setLabel] = useState("");
  const [other, setOther] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    loadOptions().then((o) => setOpts(needs === "signal" ? o.signals : o.objections), () => setOpts([]));
  }, [needs]);
  const value = label === "__autre" ? other.trim() : label;
  return (
    <form
      className="mt-3 space-y-3"
      onSubmit={(e) => {
        e.preventDefault();
        if (!value) return setError(needs === "signal" ? "Choisissez le signal d'achat." : "Choisissez l'objection.");
        start(async () => setError(await onSubmit({ label: value, comment })));
      }}
    >
      <p className="text-sm text-ink-2">
        Passage en <b>« {STATUS_BY_KEY[to]?.label} »</b> : {needs === "signal" ? "quel signal d'achat ce prospect a-t-il montré ?" : "quelle objection a fait perdre ce prospect ?"}
      </p>
      <label className="flex flex-col gap-1">
        <span className="label">{needs === "signal" ? "Type de signal d'achat" : "Type d'objection"} <span className="text-bad">*</span></span>
        <select required value={label} onChange={(e) => setLabel(e.target.value)} className="input" autoFocus>
          <option value="" disabled>{opts ? "Choisir…" : "Chargement…"}</option>
          {opts?.map((o) => <option key={o} value={o}>{o}</option>)}
          <option value="__autre">Autre…</option>
        </select>
      </label>
      {label === "__autre" && <input required value={other} onChange={(e) => setOther(e.target.value)} placeholder="Précisez" className="input" maxLength={120} />}
      <label className="flex flex-col gap-1">
        <span className="label">Commentaire <span className="font-normal text-muted">(facultatif)</span></span>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={3} maxLength={2000} className="input" />
      </label>
      {error && <p className="text-sm text-bad">{error}</p>}
      <div className="flex justify-end gap-2">
        <button type="button" onClick={onCancel} className="btn btn-ghost">Annuler</button>
        <button disabled={pending} className="btn btn-primary disabled:opacity-50">{pending ? "Enregistrement…" : "Valider"}</button>
      </div>
    </form>
  );
}

/**
 * Changement de statut avec saisie obligatoire pour « Démo » (signal d'achat) et « Perdu » (objection).
 * `request` renvoie true si le changement est enregistré, false s'il est annulé ou refusé.
 */
export function useStatusChange(source: ProspectSource) {
  const router = useRouter();
  const [ask, setAsk] = useState<{ id: string; to: string; needs: "signal" | "objection"; done: (ok: boolean) => void } | null>(null);

  const request = (id: string, to: string) =>
    new Promise<boolean>((resolve) => {
      const needs = REQUIRED_FEEDBACK[to];
      if (needs) return setAsk({ id, to, needs, done: resolve });
      changeProspectStatus(source, id, to).then(
        (r) => {
          if (r?.error) alert(r.error);
          else router.refresh();
          resolve(!r?.error);
        },
        () => resolve(false),
      );
    });

  const close = (ok: boolean) => {
    ask?.done(ok);
    setAsk(null);
  };

  const dialog = (
    <Modal open={!!ask} onClose={() => close(false)} title={ask?.needs === "signal" ? "Signal d'achat" : "Objection"}>
      {ask && (
        <FeedbackForm
          needs={ask.needs}
          to={ask.to}
          onCancel={() => close(false)}
          onSubmit={async (f) => {
            const r = await changeProspectStatus(source, ask.id, ask.to, f);
            if (r?.error) return r.error;
            close(true);
            router.refresh();
            return null;
          }}
        />
      )}
    </Modal>
  );
  return { request, dialog };
}

/** Liste « Statut » d'un prospect (tableau, fiche) : demande le signal / l'objection quand il le faut, revient en arrière si on annule. */
export function ProspectStatusSelect({ source, id, status, className = "input w-auto font-semibold" }: { source: ProspectSource; id: string; status: string; className?: string }) {
  const [value, setValue] = useState(status);
  const [busy, setBusy] = useState(false);
  const { request, dialog } = useStatusChange(source);
  useEffect(() => setValue(status), [status]);
  return (
    <>
      <select
        aria-label="Statut"
        disabled={busy}
        value={value}
        onChange={async (e) => {
          const to = e.target.value;
          const prev = value;
          setValue(to);
          setBusy(true);
          const ok = await request(id, to);
          setBusy(false);
          if (!ok) setValue(prev);
        }}
        className={className}
      >
        {STATUSES.map((s) => <option key={s.key} value={s.key}>{s.label}</option>)}
      </select>
      {dialog}
    </>
  );
}

/** Bouton « Notes » : historique des signaux, objections et commentaires du prospect, et ajout à tout moment. */
export function NotesButton({ source, id, name, className = "text-xs font-medium text-cta hover:underline" }: { source: ProspectSource; id: string; name: string; className?: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button type="button" draggable={false} onClick={() => setOpen(true)} className={className}>Notes</button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Notes · ${name}`}>
        <NotesPanel source={source} id={id} />
      </Modal>
    </>
  );
}

/** Historique + formulaire d'ajout (signal d'achat, objection ou commentaire). Utilisé dans la fenêtre « Notes » et sur la fiche. */
export function NotesPanel({ source, id }: { source: ProspectSource; id: string }) {
  const router = useRouter();
  const [notes, setNotes] = useState<ProspectNote[] | null>(null);
  const [opts, setOpts] = useState<{ signals: string[]; objections: string[] } | null>(null);
  const [kind, setKind] = useState<NoteKind>("comment");
  const [label, setLabel] = useState("");
  const [comment, setComment] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const reload = () => listProspectNotes(source, id).then(setNotes, () => setNotes([]));
  useEffect(() => {
    reload();
    loadOptions().then(setOpts, () => setOpts({ signals: [], objections: [] }));
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [source, id]);
  const choices = kind === "signal" ? opts?.signals : kind === "objection" ? opts?.objections : [];

  return (
    <div className="mt-3 space-y-4">
      <form
        className="space-y-2 rounded-xl bg-softer p-3"
        onSubmit={(e) => {
          e.preventDefault();
          setError(null);
          start(async () => {
            const r = await addProspectNote(source, id, { kind, label, comment });
            if (r?.error) return setError(r.error);
            setLabel("");
            setComment("");
            await reload();
            router.refresh();
          });
        }}
      >
        <div className="flex flex-wrap gap-2">
          <select value={kind} onChange={(e) => (setKind(e.target.value as NoteKind), setLabel(""))} className="input h-9 w-auto py-0 text-sm" aria-label="Type de note">
            <option value="comment">Commentaire</option>
            <option value="signal">Signal d&apos;achat</option>
            <option value="objection">Objection</option>
          </select>
          {kind !== "comment" && (
            <select required value={label} onChange={(e) => setLabel(e.target.value)} className="input h-9 min-w-0 flex-1 py-0 text-sm" aria-label={kind === "signal" ? "Type de signal d'achat" : "Type d'objection"}>
              <option value="" disabled>Choisir…</option>
              {choices?.map((o) => <option key={o} value={o}>{o}</option>)}
            </select>
          )}
        </div>
        <textarea value={comment} onChange={(e) => setComment(e.target.value)} rows={2} maxLength={2000} required={kind === "comment"} placeholder={kind === "comment" ? "Votre commentaire" : "Commentaire (facultatif)"} className="input text-sm" />
        {error && <p className="text-xs text-bad">{error}</p>}
        <div className="flex justify-end">
          <button disabled={pending} className="btn btn-primary py-1.5 text-sm disabled:opacity-50">{pending ? "Ajout…" : "Ajouter"}</button>
        </div>
      </form>

      <ul className="max-h-72 space-y-2 overflow-y-auto">
        {notes === null && <li className="text-sm text-muted">Chargement…</li>}
        {notes?.length === 0 && <li className="text-sm text-muted">Aucune note pour l&apos;instant.</li>}
        {notes?.map((n) => (
          <li key={n.id} className="rounded-xl border border-line p-2.5 text-sm">
            <div className="flex flex-wrap items-center gap-1.5">
              <span className={`chip ${n.kind === "signal" ? "bg-good-bg text-good" : n.kind === "objection" ? "bg-bad-bg text-bad" : "bg-soft text-ink-2"}`}>{KIND_LABEL[n.kind]}</span>
              {n.label && <b className="font-semibold">{n.label}</b>}
              {n.status && <span className="text-xs text-muted">· passage en « {STATUS_BY_KEY[n.status]?.label ?? n.status} »</span>}
            </div>
            {n.comment && <p className="mt-1 whitespace-pre-line text-ink-2">{n.comment}</p>}
            <div className="mt-1 text-xs text-muted">
              {new Date(n.created_at).toLocaleString("fr-BE", { dateStyle: "short", timeStyle: "short" })}
              {n.author ? ` · ${n.author}` : ""}
            </div>
          </li>
        ))}
      </ul>
    </div>
  );
}
