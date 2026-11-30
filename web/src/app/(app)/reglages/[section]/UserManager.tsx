"use client";
import { useActionState, useEffect, useRef, useState, useTransition } from "react";
import { addUser, removeUser, setUserPassword } from "@/app/members-actions";

/** Formulaire du propriétaire : ajoute un utilisateur avec email et mot de passe. */
export function AddUserForm() {
  const [state, action, pending] = useActionState(addUser, null);
  const ref = useRef<HTMLFormElement>(null);
  useEffect(() => {
    if (state?.ok) ref.current?.reset();
  }, [state]);
  return (
    <form ref={ref} action={action} className="rounded-2xl bg-softer p-4">
      <div className="text-sm font-semibold">Ajouter un utilisateur</div>
      <p className="mt-1 text-xs text-muted">Communiquez-lui son email et son mot de passe : il se connecte directement, sans email de confirmation. Il ne pourra pas changer son mot de passe lui-même.</p>
      <div className="mt-3 grid gap-2 sm:grid-cols-2">
        <input name="full_name" placeholder="Nom (optionnel)" className="input" />
        <input name="email" type="email" required placeholder="email@entreprise.com" className="input" autoComplete="off" />
        <input name="password" type="text" required minLength={8} placeholder="Mot de passe (8 caractères min.)" className="input" autoComplete="new-password" />
        <select name="role" defaultValue="member" className="input">
          <option value="member">Membre</option>
          <option value="admin">Admin (peut modifier les réglages)</option>
        </select>
      </div>
      <div className="mt-3 flex items-center gap-3">
        <button disabled={pending} className="btn btn-primary disabled:opacity-50">{pending ? "Création…" : "Ajouter"}</button>
        {state?.error && <span className="text-sm text-bad">{state.error}</span>}
        {state?.ok && <span className="text-sm text-good">Utilisateur ajouté.</span>}
      </div>
    </form>
  );
}

/** Actions du propriétaire sur une ligne : changer le mot de passe, retirer. */
export function UserRowActions({ userId, name, isOwner }: { userId: string; name: string; isOwner: boolean }) {
  const [open, setOpen] = useState(false);
  const [state, action, pending] = useActionState(setUserPassword.bind(null, userId), null);
  const [removing, startRemove] = useTransition();
  const [removeError, setRemoveError] = useState<string | null>(null);
  return (
    <div className="flex flex-col items-end gap-2">
      <div className="flex items-center gap-3 text-xs">
        <button type="button" onClick={() => setOpen(!open)} className="text-muted hover:text-cta">
          {isOwner ? "Définir mon mot de passe" : "Changer le mot de passe"}
        </button>
        {!isOwner && (
          <button
            type="button"
            disabled={removing}
            onClick={() =>
              confirm(`Retirer ${name} ? Il n'aura plus accès à la plateforme.`) &&
              startRemove(async () => setRemoveError((await removeUser(userId))?.error ?? null))
            }
            className="text-muted hover:text-bad"
          >
            Retirer
          </button>
        )}
      </div>
      {open && (
        <form action={action} className="flex items-center gap-2">
          <input name="password" type="text" required minLength={8} placeholder="Nouveau mot de passe" className="input w-52 py-1.5 text-sm" autoComplete="new-password" />
          <button disabled={pending} className="btn btn-primary py-1.5 text-sm disabled:opacity-50">OK</button>
        </form>
      )}
      {state?.error && <span className="text-xs text-bad">{state.error}</span>}
      {state?.ok && <span className="text-xs text-good">Mot de passe enregistré.</span>}
      {removeError && <span className="text-xs text-bad">{removeError}</span>}
    </div>
  );
}
