"use client";
import { useState, useTransition } from "react";
import { generateApproach } from "@/app/prospects-actions";
import { StatusSelect as CompanyStatusSelect } from "./[id]/ProspectClient";

/** Statut de l'entreprise, modifiable directement depuis la liste. */
export function StatusSelect({ companyId, status }: { companyId: string; status: string }) {
  return (
    <label className="flex items-center gap-2 text-sm text-muted">
      Statut <CompanyStatusSelect id={companyId} status={status} />
    </label>
  );
}

/** Demande à l'IA l'approche commerciale de l'offre, à partir de sa description. */
export function ApproachButton({ offerId }: { offerId: string }) {
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-2">
      <button
        type="button"
        disabled={pending}
        onClick={() => start(async () => setError((await generateApproach(offerId))?.error ?? null))}
        className="btn btn-ghost text-xs"
      >
        {pending ? "Rédaction…" : "Personnaliser avec l'IA d'après l'offre"}
      </button>
      {error && <span className="text-xs text-bad">{error}</span>}
    </div>
  );
}
