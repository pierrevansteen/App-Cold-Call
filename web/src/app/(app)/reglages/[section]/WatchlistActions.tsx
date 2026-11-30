"use client";
import { useTransition } from "react";
import { deleteWatchlist, setWatchlistActive } from "@/app/prospects-actions";

export function WatchlistActions({ id, active }: { id: string; active: boolean }) {
  const [pending, start] = useTransition();
  return (
    <div className="flex items-center gap-3 text-xs">
      <button disabled={pending} onClick={() => start(() => setWatchlistActive(id, !active))} className="text-muted hover:text-cta">
        {active ? "Mettre en pause" : "Réactiver"}
      </button>
      <button disabled={pending} onClick={() => confirm("Supprimer cette liste ? Les entreprises et offres déjà trouvées sont conservées.") && start(() => deleteWatchlist(id))} className="text-muted hover:text-bad">
        Supprimer
      </button>
    </div>
  );
}
