"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { refreshMapsLists } from "@/app/maps-actions";
import { ProspectStatusSelect } from "@/components/ProspectStatus";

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
