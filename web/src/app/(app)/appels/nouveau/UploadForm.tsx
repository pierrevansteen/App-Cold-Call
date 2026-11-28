"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IconUpload } from "@/components/icons";

export function UploadForm({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });

  async function submit(form: FormData) {
    setState({ busy: true });
    const res = await fetch("/api/calls/upload", { method: "POST", body: form });
    const json = await res.json().catch(() => ({}));
    if (!res.ok) return setState({ busy: false, error: json.error ?? (await res.text?.()) ?? "Échec de l'import" });
    router.push(`/appels/${json.id}`);
  }

  return (
    <form action={submit} className="mt-4 space-y-3">
      <label className="flex cursor-pointer flex-col items-center gap-2 rounded-2xl border-2 border-dashed border-line p-8 text-center hover:border-cta">
        <IconUpload className="h-6 w-6 text-cta" />
        <span className="text-sm font-semibold">Choisir un fichier</span>
        <input name="audio" type="file" accept="audio/*,video/mp4,video/webm" required className="text-xs" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <input name="title" placeholder="Titre (optionnel)" className="input" />
        <input name="prospect" placeholder="Nom du prospect (optionnel)" className="input" />
      </div>
      {state.error && <p className="text-sm text-bad">{state.error}</p>}
      <button disabled={disabled || state.busy} className="btn btn-primary disabled:opacity-50">
        {state.busy ? "Import en cours…" : "Analyser l'appel"}
      </button>
      {disabled && <p className="text-xs text-muted">Import indisponible en mode démo.</p>}
    </form>
  );
}
