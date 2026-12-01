import Link from "next/link";

/** Filtres complémentaires des onglets Prospection : présence d'un e-mail et d'un téléphone. */
export function ContactFilters({ email, tel }: { email?: string; tel?: string }) {
  return (
    <>
      <select name="email" defaultValue={email ?? ""} className="input h-9 w-auto shrink-0 py-0" aria-label="E-mail du contact">
        <option value="">E-mail : tous</option>
        <option value="avec">Contact a un e-mail</option>
        <option value="sans">Contact n&apos;a pas d&apos;e-mail</option>
      </select>
      <select name="tel" defaultValue={tel ?? ""} className="input h-9 w-auto shrink-0 py-0" aria-label="Téléphone du contact">
        <option value="">Téléphone : tous</option>
        <option value="avec">Contact a un téléphone</option>
        <option value="sans">Contact n&apos;a pas de téléphone</option>
      </select>
    </>
  );
}

/** Bascule Liste / Kanban : garde tous les filtres en cours. */
export function ViewToggle({ base, params, view }: { base: string; params: Record<string, string | undefined>; view: "liste" | "kanban" }) {
  const href = (v: "liste" | "kanban") => {
    const q = new URLSearchParams(Object.entries(params).filter(([k, x]) => x && k !== "vue" && k !== "page") as [string, string][]);
    if (v === "kanban") q.set("vue", "kanban");
    return `${base}${q.size ? `?${q}` : ""}`;
  };
  return (
    <div className="flex shrink-0 gap-1 rounded-full border border-line bg-white p-1" role="group" aria-label="Affichage">
      {(["liste", "kanban"] as const).map((v) => (
        <Link key={v} href={href(v)} aria-current={view === v ? "true" : undefined} className={`rounded-full px-3 py-1 text-sm font-medium ${view === v ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}>
          {v === "liste" ? "Liste" : "Kanban"}
        </Link>
      ))}
    </div>
  );
}
