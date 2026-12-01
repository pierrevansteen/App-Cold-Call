"use client";
import { useRouter } from "next/navigation";
import { useEffect, useState } from "react";
import { NotesButton, useStatusChange } from "@/components/ProspectStatus";
import { STATUSES } from "@/lib/prospects/taxonomy";

export interface KanbanCard {
  id: string;
  name: string;
  status: string;
  node: React.ReactNode; // contenu de la carte, rendu côté serveur
}

/**
 * Vue Kanban de la prospection : une colonne par statut.
 * On change le statut en glissant une carte vers une autre colonne (souris), ou avec la liste « Statut » de la carte (clavier, mobile).
 * « Démo » demande le signal d'achat, « Perdu » l'objection : la carte revient à sa place si on annule.
 */
export function Kanban({ kind, cards, counts, perColumn }: { kind: "recrutement" | "maps"; cards: KanbanCard[]; counts: Record<string, number>; perColumn: number }) {
  const router = useRouter();
  const [items, setItems] = useState(cards);
  const [total, setTotal] = useState(counts);
  const [over, setOver] = useState<string | null>(null);
  const { request, dialog } = useStatusChange(kind);
  // Fin de glisser n'importe où dans la page (lâché hors d'une colonne, Échap…) : plus de colonne en surbrillance
  useEffect(() => {
    const end = () => setOver(null);
    window.addEventListener("dragend", end);
    window.addEventListener("drop", end);
    return () => {
      window.removeEventListener("dragend", end);
      window.removeEventListener("drop", end);
    };
  }, []);
  useEffect(() => {
    setItems(cards);
    setTotal(counts);
  }, [cards, counts]);

  const move = (id: string, to: string) => {
    const card = items.find((c) => c.id === id);
    if (!card || card.status === to) return;
    const from = card.status;
    const shift = (a: string, b: string) => {
      setItems((xs) => xs.map((c) => (c.id === id ? { ...c, status: b } : c)));
      setTotal((t) => ({ ...t, [a]: Math.max(0, (t[a] ?? 1) - 1), [b]: (t[b] ?? 0) + 1 }));
    };
    // Affichage immédiat, puis enregistrement (avec saisie obligatoire pour Démo / Perdu) ; retour en arrière si annulé
    shift(from, to);
    // Pas de startTransition ici : React n'afficherait la fenêtre de saisie qu'à la fin de la transition, donc jamais.
    void request(id, to).then((ok) => {
      if (!ok) shift(to, from);
      else router.refresh();
    });
  };

  return (
    <>
    {dialog}
    <div className="-mx-1 flex gap-3 overflow-x-auto px-1 pb-3">
      {STATUSES.map((s) => {
        const col = items.filter((c) => c.status === s.key);
        const n = total[s.key] ?? col.length;
        return (
          <section
            key={s.key}
            aria-label={s.label}
            onDragOver={(e) => {
              e.preventDefault();
              setOver(s.key);
            }}
            onDragLeave={() => setOver((o) => (o === s.key ? null : o))}
            onDrop={(e) => {
              e.preventDefault();
              setOver(null);
              move(e.dataTransfer.getData("text/plain"), s.key);
            }}
            className={`flex w-72 shrink-0 flex-col rounded-2xl border p-2 ${over === s.key ? "border-cta bg-soft" : "border-line bg-softer"}`}
          >
            <header className="flex items-center justify-between px-1.5 pb-2 pt-1">
              <span className={`chip ${s.tone}`}>{s.label}</span>
              <span className="text-xs font-semibold tabular-nums text-muted">{n.toLocaleString("fr-FR")}</span>
            </header>
            <div className="flex max-h-[68vh] min-h-24 flex-col gap-2 overflow-y-auto">
              {col.map((c) => (
                <article
                  key={c.id}
                  draggable
                  onDragStart={(e) => {
                    e.dataTransfer.setData("text/plain", c.id);
                    e.dataTransfer.effectAllowed = "move";
                    // Aspect « en cours de glisser » posé sur l'élément lui-même (pas dans l'état React) : si la carte change
                    // de colonne, React crée un nouvel élément propre ; sinon « dragend » le retire. Elle ne peut pas rester grisée.
                    const el = e.currentTarget;
                    requestAnimationFrame(() => el.classList.add("opacity-40"));
                  }}
                  onDragEnd={(e) => e.currentTarget.classList.remove("opacity-40")}
                  title="Glissez la carte dans une autre colonne pour changer son statut"
                  className="cursor-grab rounded-xl border border-line bg-white p-3 text-sm shadow-sm hover:border-cta active:cursor-grabbing"
                >
                  {c.node}
                  <div className="mt-2 flex items-center justify-between gap-2">
                    <label className="flex items-center gap-1.5 text-xs text-muted">
                      Statut
                      <select value={c.status} onChange={(e) => move(c.id, e.target.value)} className="input h-7 w-auto py-0 text-xs" aria-label="Changer le statut">
                        {STATUSES.map((x) => <option key={x.key} value={x.key}>{x.label}</option>)}
                      </select>
                    </label>
                    <NotesButton source={kind} id={c.id} name={c.name} />
                  </div>
                </article>
              ))}
              {!col.length && <p className="px-2 py-6 text-center text-xs text-muted">Glissez une carte ici</p>}
              {n > col.length && col.length >= perColumn && (
                <p className="px-2 py-2 text-center text-xs text-muted">+ {(n - col.length).toLocaleString("fr-FR")} autres : affinez avec les filtres ou passez en vue liste</p>
              )}
            </div>
          </section>
        );
      })}
    </div>
    </>
  );
}
