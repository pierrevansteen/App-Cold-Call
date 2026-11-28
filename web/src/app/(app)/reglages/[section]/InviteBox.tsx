"use client";
import { useState, useTransition } from "react";
import { makeInvite } from "@/app/actions";

export function InviteBox() {
  const [role, setRole] = useState<"member" | "admin">("member");
  const [link, setLink] = useState<string | null>(null);
  const [pending, start] = useTransition();
  return (
    <div className="rounded-2xl bg-softer p-4">
      <div className="text-sm font-semibold">Inviter un membre</div>
      <div className="mt-3 flex flex-wrap gap-2">
        <select value={role} onChange={(e) => setRole(e.target.value as "member")} className="input w-auto">
          <option value="member">Membre</option>
          <option value="admin">Admin</option>
        </select>
        <button disabled={pending} onClick={() => start(async () => setLink(await makeInvite(role)))} className="btn btn-primary">Créer un lien d&apos;invitation</button>
      </div>
      {link && (
        <div className="mt-3 flex gap-2">
          <input readOnly value={link} className="input text-xs" onFocus={(e) => e.target.select()} />
          <button onClick={() => navigator.clipboard.writeText(link)} className="btn btn-ghost">Copier</button>
        </div>
      )}
      <p className="mt-2 text-xs text-muted">Le lien est valable 7 jours et ne sert qu&apos;une fois.</p>
    </div>
  );
}
