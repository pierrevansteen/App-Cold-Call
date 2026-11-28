"use client";
import { useState } from "react";

/** Délivre un jeton et le transmet au content script de l'extension (window.postMessage). */
export function Connect() {
  const [state, setState] = useState<"idle" | "busy" | "done" | "error">("idle");
  const connect = async () => {
    setState("busy");
    const r = await fetch("/api/extension/token", { method: "POST" });
    if (!r.ok) return setState("error");
    const data = await r.json();
    window.postMessage({ type: "FLUGIA_EXTENSION_TOKEN", ...data, apiBase: window.location.origin }, window.location.origin);
    setState("done");
  };
  return (
    <div className="mt-4">
      {state === "done" ? (
        <p className="rounded-xl bg-good-bg p-3 text-sm text-good">C&apos;est fait ! Vous pouvez fermer cet onglet et lancer un enregistrement depuis votre réunion.</p>
      ) : (
        <>
          <p className="text-sm text-muted">L&apos;extension doit être installée. Elle pourra ensuite envoyer vos enregistrements dans votre espace.</p>
          <button onClick={connect} disabled={state === "busy"} className="btn btn-primary mx-auto mt-5">
            {state === "busy" ? "Connexion…" : "Connecter mon compte"}
          </button>
          {state === "error" && <p className="mt-3 text-sm text-bad">Connectez-vous d&apos;abord à FLUGIA Appels, puis réessayez.</p>}
        </>
      )}
    </div>
  );
}
