import Link from "next/link";
import { IconKanban, IconList } from "./icons";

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
        <option value="mobile">Contact a un mobile</option>
        <option value="fixe">Contact a un fixe</option>
      </select>
    </>
  );
}

/** Bascule Liste / Kanban (pictos, à la hauteur de la recherche et de la cloche) : garde tous les filtres en cours. */
export function ViewToggle({ base, params, view }: { base: string; params: Record<string, string | undefined>; view: "liste" | "kanban" }) {
  const href = (v: "liste" | "kanban") => {
    const q = new URLSearchParams(Object.entries(params).filter(([k, x]) => x && k !== "vue" && k !== "page") as [string, string][]);
    if (v === "kanban") q.set("vue", "kanban");
    return `${base}${q.size ? `?${q}` : ""}`;
  };
  const items = [
    { v: "liste" as const, label: "Vue liste", Icon: IconList },
    { v: "kanban" as const, label: "Vue Kanban", Icon: IconKanban },
  ];
  return (
    <div className="flex h-9 shrink-0 items-center gap-0.5 rounded-full border border-line bg-white p-0.5" role="group" aria-label="Affichage">
      {items.map(({ v, label, Icon }) => (
        <Link
          key={v}
          href={href(v)}
          aria-label={label}
          title={label}
          aria-current={view === v ? "true" : undefined}
          className={`grid h-8 w-8 place-items-center rounded-full ${view === v ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}
        >
          <Icon className="h-4 w-4" />
        </Link>
      ))}
    </div>
  );
}
