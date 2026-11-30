"use client";
import { useRouter } from "next/navigation";
import { useState } from "react";
import { IconUpload } from "@/components/icons";

export function UploadForm({ disabled, callTypes }: { disabled: boolean; callTypes: string[] }) {
  const router = useRouter();
  const [state, setState] = useState<{ busy: boolean; error?: string }>({ busy: false });

  async function submit(form: FormData) {
    const file = form.get("audio") as File;
    if (!file?.size) return setState({ busy: false, error: "Choisissez un fichier." });
    if (file.size > 500 * 1024 * 1024) return setState({ busy: false, error: "Fichier trop volumineux (500 Mo maximum)." });
    setState({ busy: true });
    const fail = (error: string) => setState({ busy: false, error });
    // 1. Création de l'appel + URL d'envoi directe
    const r1 = await fetch("/api/calls/upload", {
      method: "POST",
      headers: { "content-type": "application/json" },
      body: JSON.stringify({ filename: file.name, title: form.get("title"), prospect: form.get("prospect"), callType: form.get("call_type") || null }),
    });
    const j1 = await r1.json().catch(() => ({}));
    if (!r1.ok) return fail(j1.error ?? "Échec de l'import");
    // 2. Envoi direct vers le stockage (pas de limite de taille Vercel)
    const r2 = await fetch(j1.uploadUrl, { method: "PUT", headers: { "content-type": file.type || "application/octet-stream" }, body: file });
    if (!r2.ok) return fail("L'envoi du fichier a échoué. Réessayez.");
    // 3. Lancement de l'analyse
    const r3 = await fetch("/api/calls/upload/complete", { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify({ id: j1.id }) });
    const j3 = await r3.json().catch(() => ({}));
    if (!r3.ok) return fail(j3.error ?? "Impossible de lancer l'analyse");
    router.push(`/appels/${j1.id}`);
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
      <label className="block space-y-1.5">
        <span className="label">Type d&apos;appel</span>
        <select name="call_type" defaultValue="" className="input">
          <option value="">Détection automatique</option>
          {callTypes.map((t) => <option key={t} value={t}>{t}</option>)}
        </select>
      </label>
      {state.error && <p className="text-sm text-bad">{state.error}</p>}
      <button disabled={disabled || state.busy} className="btn btn-primary disabled:opacity-50">
        {state.busy ? "Envoi en cours…" : "Analyser l'appel"}
      </button>
      {disabled && <p className="text-xs text-muted">Import indisponible en mode démo.</p>}
    </form>
  );
}
