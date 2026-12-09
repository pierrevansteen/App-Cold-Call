import Link from "next/link";
import { conversationsForProspect } from "@/lib/whatsapp/data";
import { formatWaId } from "@/lib/whatsapp/util";
import { relativeDay } from "@/lib/format";
import { WaIcon } from "./WaTabs";

/** Fiche prospect : ses conversations WhatsApp Business (tous numéros confondus). */
export async function ProspectConversations({ wsId, source, prospectId }: { wsId: string; source: "recrutement" | "maps"; prospectId: string }) {
  const convs = await conversationsForProspect(wsId, source, prospectId);
  if (!convs.length) return null;
  return (
    <section className="card p-5">
      <h2 className="flex items-center gap-2 font-bold"><span className="text-[#1faa59]"><WaIcon className="h-4 w-4" /></span> Conversations WhatsApp</h2>
      <ul className="mt-3 divide-y divide-line">
        {convs.map((c) => (
          <li key={c.id}>
            <Link href={`/whatsapp?c=${c.id}`} className="block py-2.5 hover:text-cta">
              <div className="flex items-baseline justify-between gap-2 text-sm">
                <span className="font-semibold">{c.profile_name ?? formatWaId(c.wa_id)}</span>
                <span className="shrink-0 text-xs text-muted">{c.last_message_at ? relativeDay(c.last_message_at) : ""}</span>
              </div>
              <div className="truncate text-xs text-muted">
                {c.number_label} · {c.last_direction === "out" ? "Vous : " : ""}
                {c.last_preview ?? "Pas encore de message"}
              </div>
              {c.unread_count > 0 && <span className="chip mt-1 bg-good-bg text-good">{c.unread_count} non lu{c.unread_count > 1 ? "s" : ""}</span>}
            </Link>
          </li>
        ))}
      </ul>
    </section>
  );
}
