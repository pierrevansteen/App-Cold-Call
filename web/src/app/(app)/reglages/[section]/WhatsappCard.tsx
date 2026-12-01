"use client";
import { useActionState, useState } from "react";
import { saveWhatsapp } from "@/app/actions";

/** WhatsApp : chaque utilisateur connecte son propre numéro (les boutons WhatsApp des prospects l'utilisent). */
export function WhatsappCard({ number, disabled }: { number: string | null; disabled: boolean }) {
  const [state, action, pending] = useActionState(saveWhatsapp, null);
  const [open, setOpen] = useState(false);
  const connected = !!number;
  return (
    <div className="rounded-2xl border border-line p-4">
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div>
          <div className="font-semibold">WhatsApp <span className="font-normal text-muted">· votre numéro</span></div>
          <div className="text-xs text-muted">
            Chaque utilisateur connecte son propre numéro. Sur les prospects dont le téléphone est un mobile, les boutons « Appeler » et « Message » ouvrent la conversation dans WhatsApp, depuis le compte ouvert sur votre ordinateur ou votre téléphone.
          </div>
          {connected && <div className="mt-1 text-sm font-medium">{number}</div>}
        </div>
        {!disabled && (
          <div className="flex shrink-0 items-center gap-2">
            {connected && <span className="chip bg-good-bg text-good">Connecté</span>}
            <button type="button" onClick={() => setOpen(!open)} className={`btn shrink-0 ${connected ? "btn-ghost" : "btn-primary"}`}>{open ? "Fermer" : connected ? "Modifier" : "Connecter"}</button>
          </div>
        )}
      </div>
      {open && (
        <form action={action} className="mt-4 space-y-3">
          <div className="flex flex-wrap gap-2">
            <select name="country" defaultValue="be" className="input w-auto" aria-label="Pays du numéro">
              <option value="be">Belgique (+32)</option>
              <option value="fr">France (+33)</option>
              <option value="ch">Suisse (+41)</option>
              <option value="lu">Luxembourg (+352)</option>
            </select>
            <input name="number" defaultValue={number ?? ""} placeholder="+32 470 12 34 56" className="input min-w-0 flex-1" inputMode="tel" autoComplete="tel" />
          </div>
          <p className="text-xs text-muted">Le numéro de votre compte WhatsApp (ou WhatsApp Business). Laissez vide puis enregistrez pour le déconnecter.</p>
          {state?.error && <p className="text-sm text-bad">{state.error}</p>}
          {state?.ok && <p className="text-sm text-good">Numéro enregistré.</p>}
          <button disabled={pending} className="btn btn-primary">{pending ? "Enregistrement…" : "Enregistrer"}</button>
        </form>
      )}
    </div>
  );
}
