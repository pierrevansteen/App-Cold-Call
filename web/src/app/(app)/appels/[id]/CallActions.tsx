"use client";
import { useState, useTransition } from "react";
import { IconDots } from "@/components/icons";
import { removeCall } from "@/app/actions";

export function CallActions({ id, isExample }: { id: string; isExample: boolean }) {
  const [open, setOpen] = useState(false);
  const [pending, start] = useTransition();
  const [msg, setMsg] = useState<string | null>(null);

  const reanalyze = async () => {
    setOpen(false);
    const r = await fetch(`/api/calls/${id}/process`, { method: "POST" });
    setMsg(r.ok ? "Nouvelle analyse lancée." : "Impossible de relancer l'analyse.");
  };

  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="grid h-9 w-9 place-items-center rounded-full border border-line bg-white hover:border-cta" aria-label="Plus d'actions">
        <IconDots />
      </button>
      {msg && <span className="absolute right-0 top-11 whitespace-nowrap text-xs text-muted">{msg}</span>}
      {open && (
        <div className="card absolute right-0 z-20 mt-2 w-52 p-1.5 shadow-lg">
          {!isExample && (
            <button onClick={reanalyze} className="block w-full rounded-lg px-3 py-2 text-left text-sm hover:bg-softer">Relancer l&apos;analyse</button>
          )}
          <button
            disabled={pending}
            onClick={() => confirm("Supprimer cet appel, son enregistrement et son analyse ? Action irréversible.") && start(() => removeCall(id))}
            className="block w-full rounded-lg px-3 py-2 text-left text-sm text-bad hover:bg-bad-bg"
          >
            Supprimer l&apos;appel
          </button>
        </div>
      )}
    </div>
  );
}
