"use client";
import { useActionState, useState, useTransition } from "react";
import { addKnowledgeSite, deleteKnowledgeSource, resyncKnowledgeSite, uploadKnowledgeFiles } from "@/app/whatsapp-knowledge-actions";

type Opt = { id: string; label: string };

function Feedback({ state }: { state: { ok?: boolean; error?: string; message?: string } | null }) {
  if (!state) return null;
  return <p className={`text-sm ${state.error ? "text-bad" : "text-good"}`}>{state.error ?? state.message}</p>;
}

function NumberSelect({ numbers }: { numbers: Opt[] }) {
  return (
    <select name="number_id" defaultValue="" className="input w-auto text-sm" aria-label="Numéro concerné">
      <option value="">Tous les numéros</option>
      {numbers.map((n) => <option key={n.id} value={n.id}>{n.label}</option>)}
    </select>
  );
}

export function AddSiteForm({ numbers }: { numbers: Opt[] }) {
  const [state, action, pending] = useActionState(addKnowledgeSite, null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap gap-2">
        <input name="url" type="url" inputMode="url" required placeholder="https://flugia.com" className="input min-w-0 flex-1" aria-label="Adresse du site" />
        {numbers.length > 1 && <NumberSelect numbers={numbers} />}
        <button disabled={pending} className="btn btn-primary">{pending ? "Ajout…" : "Ajouter le site"}</button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function UploadFilesForm({ numbers, accept }: { numbers: Opt[]; accept: string }) {
  const [state, action, pending] = useActionState(uploadKnowledgeFiles, null);
  return (
    <form action={action} className="space-y-2">
      <div className="flex flex-wrap items-center gap-2">
        <input name="files" type="file" multiple accept={accept} required className="input min-w-0 flex-1 text-sm file:mr-3 file:rounded-full file:border-0 file:bg-soft file:px-3 file:py-1 file:text-sm file:font-semibold file:text-cta" aria-label="Documents" />
        {numbers.length > 1 && <NumberSelect numbers={numbers} />}
        <button disabled={pending} className="btn btn-primary">{pending ? "Lecture des documents…" : "Ajouter"}</button>
      </div>
      <Feedback state={state} />
    </form>
  );
}

export function SourceActions({ id, name, site }: { id: string; name: string; site: boolean }) {
  const [pending, start] = useTransition();
  const [info, setInfo] = useState<string | null>(null);
  return (
    <span className="flex shrink-0 items-center gap-3 text-xs font-medium">
      {info && <span className="text-muted">{info}</span>}
      {site && (
        <button type="button" disabled={pending} onClick={() => start(async () => setInfo((await resyncKnowledgeSite(id))?.message ?? null))} className="text-cta hover:underline">
          Relire le site
        </button>
      )}
      <button type="button" disabled={pending} onClick={() => confirm(`Retirer « ${name} » de la base de connaissances ?`) && start(async () => void (await deleteKnowledgeSource(id)))} className="text-muted hover:text-bad">
        Supprimer
      </button>
    </span>
  );
}
