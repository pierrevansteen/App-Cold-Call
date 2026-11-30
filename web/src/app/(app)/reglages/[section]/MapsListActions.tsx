"use client";
import { useTransition } from "react";
import { deleteMapsList, setMapsListActive } from "@/app/maps-actions";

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
