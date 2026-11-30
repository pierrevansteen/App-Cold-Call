"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";

/** Lance la collecte des offres en arrière-plan, puis recharge la liste après quelques minutes. */
export function RefreshButton() {
  const router = useRouter();
  const [state, setState] = useState<"idle" | "running" | "error">("idle");
  const run = async () => {
    setState("running");
    const res = await fetch("/api/prospects/collect", { method: "POST" }).catch(() => null);
    if (!res?.ok) return setState("error");
    // La collecte prend 1 à 4 minutes : on rafraîchit la page à intervalles.
    let n = 0;
    const t = setInterval(() => {
      router.refresh();
      if (++n >= 8) {
        clearInterval(t);
        setState("idle");
      }
    }, 30_000);
  };
  return (
    <button onClick={run} disabled={state === "running"} className="btn btn-ghost h-9 py-0" title="Les offres sont aussi récupérées automatiquement chaque matin à 6 h">
      {state === "running" ? "Recherche en cours… (quelques minutes)" : state === "error" ? "Échec, réessayer" : "Mettre à jour maintenant"}
    </button>
  );
}
