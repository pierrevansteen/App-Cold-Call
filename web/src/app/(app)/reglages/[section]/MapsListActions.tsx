"use client";
import { useTransition } from "react";
import { deleteMapsList, moveMapsList, setMapsListActive } from "@/app/maps-actions";

export function MapsListActions({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-3 text-xs">
      <button disabled={pending} onClick={() => start(() => setMapsListActive(id, !active))} className="text-muted hover:text-cta">
        {active ? "Mettre en pause" : "Réactiver"}
      </button>
      <button
        disabled={pending}
        onClick={() => confirm("Supprimer cette liste ? Les établissements déjà traités (statut autre que « Nouveau ») ou présents dans une autre liste sont conservés.") && start(() => deleteMapsList(id))}
        className="text-muted hover:text-bad"
      >
        Supprimer
      </button>
    </div>
  );
}

/** Monter / descendre la liste dans l'ordre de priorité du sourcing automatique. */
export function MapsPriorityButtons({ id, first, last }: { id: string; first: boolean; last: boolean }) {
  const [pending, start] = useTransition();
  if (first && last) return null;
  return (
    <div className="mt-1 flex flex-col text-xs leading-none text-muted">
      <button disabled={pending || first} onClick={() => start(() => moveMapsList(id, "up"))} className="px-1 py-0.5 hover:text-cta disabled:opacity-30" aria-label="Monter en priorité" title="Monter en priorité">▲</button>
      <button disabled={pending || last} onClick={() => start(() => moveMapsList(id, "down"))} className="px-1 py-0.5 hover:text-cta disabled:opacity-30" aria-label="Descendre en priorité" title="Descendre en priorité">▼</button>
    </div>
  );
}
