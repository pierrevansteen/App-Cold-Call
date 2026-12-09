"use client";
import Link from "next/link";
import { useState } from "react";
import { IconBell } from "./icons";

type N = { id: string; message: string; call_id: string | null; link?: string | null; created_at: string };

export function Notifications({ items }: { items: N[] }) {
  const [open, setOpen] = useState(false);
  return (
    <div className="relative">
      <button onClick={() => setOpen(!open)} className="relative grid h-9 w-9 place-items-center rounded-full border border-line bg-white hover:border-cta" aria-label="Notifications">
        <IconBell />
        {items.length > 0 && <span className="absolute -right-0.5 -top-0.5 h-2.5 w-2.5 rounded-full bg-main" />}
      </button>
      {open && (
        <div className="card absolute right-0 z-20 mt-2 w-80 p-3 shadow-lg">
          <div className="mb-2 text-sm font-semibold">Notifications</div>
          {items.length === 0 ? (
            <p className="text-sm text-muted">Rien de neuf. Vous serez prévenu dès qu&apos;une analyse est prête.</p>
          ) : (
            items.map((n) => (
              <Link key={n.id} href={n.link ?? (n.call_id ? `/appels/${n.call_id}` : "#")} className="block rounded-lg p-2 text-sm hover:bg-softer">
                {n.message}
              </Link>
            ))
          )}
        </div>
      )}
    </div>
  );
}
