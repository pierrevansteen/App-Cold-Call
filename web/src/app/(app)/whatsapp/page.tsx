import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer, listMembers } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { getThread, listConversations, listNumbers, listTemplates, type ConvFilter, type ConversationRow, type WaMessage } from "@/lib/whatsapp/data";
import { formatWaId, isWindowOpen, windowMinutesLeft } from "@/lib/whatsapp/util";
import { STATUS_BY_KEY } from "@/lib/prospects/taxonomy";
import { fmtDate, fmtHour } from "@/lib/format";
import { WaEmpty, WaTabs } from "@/components/whatsapp/WaTabs";
import { Composer, MarkRead, ScrollToEnd, ThreadSide } from "@/components/whatsapp/InboxClient";
import { AutoRefresh } from "../appels/[id]/AutoRefresh";

export const dynamic = "force-dynamic";

type Search = { c?: string; numero?: string; filtre?: string; q?: string };
const FILTERS: { key: ConvFilter; label: string }[] = [
  { key: "toutes", label: "Toutes" },
  { key: "non-lues", label: "Non lues" },
  { key: "moi", label: "À moi" },
  { key: "ia", label: "Agent IA" },
  { key: "humain", label: "Reprises" },
];

export default async function WhatsappInbox({ searchParams }: { searchParams: Promise<Search> }) {
  const sp = await searchParams;
  const v = (await getViewer())!;
  const admin = v.role !== "member";
  const numbers = await listNumbers(v.workspace.id);
  const filter = (FILTERS.some((f) => f.key === sp.filtre) ? sp.filtre : "toutes") as ConvFilter;
  const number = numbers.find((n) => n.id === sp.numero);

  if (!numbers.length) {
    return (
      <>
        <PageHeader title="WhatsApp" subtitle="Conversations WhatsApp Business de l'équipe" />
        <WaTabs current="conversations" />
        {isDemo ? <p className="rounded-xl bg-warn-bg p-3 text-sm text-warn">WhatsApp Business a besoin de la base de données : indisponible en mode démo.</p> : <WaEmpty admin={admin} />}
      </>
    );
  }

  const [convs, thread, members] = await Promise.all([
    listConversations(v.workspace.id, v.user_id, { number: number?.id, filter, q: sp.q }),
    sp.c ? getThread(sp.c) : Promise.resolve(null),
    listMembers(v.workspace.id),
  ]);
  const threadNumber = thread ? numbers.find((n) => n.id === thread.conversation.number_id) : undefined;
  const templates = threadNumber ? await listTemplates(v.workspace.id, { approvedOnly: true, wabaId: threadNumber.waba_id }) : [];
  const who = Object.fromEntries(members.map((m) => [m.user_id, m.full_name || m.email]));
  const href = (p: Partial<Search>) => {
    const q = new URLSearchParams();
    const next = { numero: number?.id, filtre: filter === "toutes" ? undefined : filter, q: sp.q, c: sp.c, ...p };
    for (const [k, val] of Object.entries(next)) if (val) q.set(k, val);
    return `/whatsapp${q.size ? `?${q}` : ""}`;
  };

  return (
    <>
      <PageHeader title="WhatsApp" subtitle={`${numbers.length} numéro${numbers.length > 1 ? "s" : ""} · ${numbers.map((n) => n.label).join(", ")}`}>
        <form role="search" className="min-w-0 flex-1 sm:w-auto sm:flex-none">
          {number && <input type="hidden" name="numero" value={number.id} />}
          {filter !== "toutes" && <input type="hidden" name="filtre" value={filter} />}
          <input name="q" type="search" defaultValue={sp.q ?? ""} placeholder="Nom ou numéro…" aria-label="Rechercher une conversation" className="input h-9 w-full rounded-full py-0 sm:w-56" />
        </form>
      </PageHeader>
      <WaTabs current="conversations" />
      <AutoRefresh every={7000} />

      <div className="grid gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        {/* Liste des conversations */}
        <aside className={`card flex max-h-[78vh] flex-col overflow-hidden ${thread ? "hidden lg:flex" : ""}`}>
          <div className="space-y-2 border-b border-line p-3">
            <div className="flex flex-wrap gap-1">
              {FILTERS.map((f) => (
                <Link key={f.key} href={href({ filtre: f.key === "toutes" ? undefined : f.key, c: undefined })} className={`chip border ${filter === f.key ? "border-cta bg-soft text-cta" : "border-line bg-white text-ink-2 hover:border-cta"}`}>
                  {f.label}
                </Link>
              ))}
            </div>
            {numbers.length > 1 && (
              <div className="flex flex-wrap gap-1">
                <Link href={href({ numero: undefined, c: undefined })} className={`chip ${!number ? "bg-ink text-white" : "bg-softer text-muted hover:text-ink"}`}>Tous les numéros</Link>
                {numbers.map((n) => (
                  <Link key={n.id} href={href({ numero: n.id, c: undefined })} className={`chip ${number?.id === n.id ? "bg-ink text-white" : "bg-softer text-muted hover:text-ink"}`}>{n.label}</Link>
                ))}
              </div>
            )}
          </div>
          <ul className="flex-1 divide-y divide-line overflow-y-auto">
            {!convs.length && <li className="p-6 text-center text-sm text-muted">Aucune conversation{sp.q ? ` pour « ${sp.q} »` : ""}.</li>}
            {convs.map((c) => (
              <li key={c.id}>
                <Link href={href({ c: c.id })} className={`block px-3 py-2.5 hover:bg-softer ${thread?.conversation.id === c.id ? "bg-soft" : ""}`}>
                  <div className="flex items-baseline justify-between gap-2">
                    <span className={`truncate text-sm ${c.unread_count ? "font-bold" : "font-semibold"}`}>{title(c)}</span>
                    <span className="shrink-0 text-[11px] text-muted">{c.last_message_at ? shortTime(c.last_message_at) : ""}</span>
                  </div>
                  <div className="mt-0.5 flex items-center gap-2">
                    <span className={`min-w-0 flex-1 truncate text-xs ${c.unread_count ? "text-ink" : "text-muted"}`}>
                      {c.last_direction === "out" ? "Vous : " : ""}
                      {c.last_preview ?? "Pas encore de message"}
                    </span>
                    {c.unread_count > 0 && <span className="rounded-full bg-[#1faa59] px-1.5 text-[11px] font-bold leading-5 text-white">{c.unread_count}</span>}
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {numbers.length > 1 && <span className="chip bg-softer px-1.5 py-0 text-[10px] text-muted">{c.number_label}</span>}
                    {c.ai_paused ? <span className="chip bg-warn-bg px-1.5 py-0 text-[10px] text-warn">Humain</span> : threadAi(numbers, c) && <span className="chip bg-soft px-1.5 py-0 text-[10px] text-cta">IA</span>}
                    {c.prospect_status && <span className={`chip px-1.5 py-0 text-[10px] ${STATUS_BY_KEY[c.prospect_status]?.tone ?? "bg-soft text-ink-2"}`}>{STATUS_BY_KEY[c.prospect_status]?.label}</span>}
                    {c.status === "closed" && <span className="chip bg-softer px-1.5 py-0 text-[10px] text-muted">Terminée</span>}
                  </div>
                </Link>
              </li>
            ))}
          </ul>
        </aside>

        {/* Conversation */}
        {thread && threadNumber ? (
          <div className="grid min-w-0 gap-4 xl:grid-cols-[minmax(0,1fr)_260px]">
            <section className="card flex max-h-[78vh] min-w-0 flex-col overflow-hidden">
              <header className="flex flex-wrap items-center justify-between gap-2 border-b border-line px-4 py-3">
                <div className="min-w-0">
                  <Link href={href({ c: undefined })} className="mb-1 block text-xs text-muted hover:text-cta lg:hidden">← Conversations</Link>
                  <div className="truncate font-bold">{title(thread.conversation)}</div>
                  <div className="text-xs text-muted">
                    {formatWaId(thread.conversation.wa_id)}
                    {thread.conversation.profile_name && thread.conversation.prospect_name ? ` · ${thread.conversation.profile_name} sur WhatsApp` : ""} · via {threadNumber.label}
                  </div>
                </div>
                <WindowChip at={thread.conversation.last_inbound_at} />
              </header>
              <div id="wa-thread" className="flex-1 space-y-2 overflow-y-auto bg-softer px-3 py-4 sm:px-5">
                {!thread.messages.length && <p className="py-10 text-center text-sm text-muted">Pas encore de message. Le premier message doit être un modèle validé par Meta.</p>}
                {thread.messages.map((m, i) => {
                  const day = fmtDate(m.created_at, { weekday: "long", day: "numeric", month: "long" });
                  const prevDay = i > 0 ? fmtDate(thread.messages[i - 1].created_at, { weekday: "long", day: "numeric", month: "long" }) : null;
                  return (
                    <div key={m.id}>
                      {day !== prevDay && <div className="my-3 text-center text-[11px] font-semibold uppercase tracking-wide text-muted">{day}</div>}
                      <Bubble m={m} author={m.sent_by ? who[m.sent_by] : null} />
                    </div>
                  );
                })}
                <ScrollToEnd count={thread.messages.length} />
              </div>
              <Composer
                conversationId={thread.conversation.id}
                windowOpen={isWindowOpen(thread.conversation.last_inbound_at)}
                templates={templates.map((t) => ({ id: t.id, name: t.name, language: t.language, body: t.body ?? "", var_count: t.var_count }))}
                defaults={{ prenom: thread.conversation.profile_name?.split(/\s+/)[0] ?? "", nom: thread.conversation.prospect_name ?? "", expediteur: v.full_name.split(/\s+/)[0] ?? "" }}
              />
              {thread.conversation.unread_count > 0 && <MarkRead id={thread.conversation.id} />}
            </section>
            <ThreadSide
              conversation={{
                id: thread.conversation.id,
                prospect_source: thread.conversation.prospect_source,
                prospect_id: thread.conversation.prospect_id,
                prospect_name: thread.conversation.prospect_name,
                prospect_status: thread.conversation.prospect_status,
                profile_name: thread.conversation.profile_name,
                assigned_to: thread.conversation.assigned_to,
                status: thread.conversation.status,
                ai_paused: thread.conversation.ai_paused,
                ai_handoff_reason: thread.conversation.ai_handoff_reason,
                ai_reply_count: thread.conversation.ai_reply_count,
              }}
              agent={{ enabled: threadNumber.ai_enabled, max: threadNumber.ai_max_replies }}
              members={members.map((m) => ({ id: m.user_id, name: m.full_name || m.email }))}
            />
          </div>
        ) : (
          <section className="card hidden place-items-center p-10 text-center text-sm text-muted lg:grid">
            <div>
              <p className="font-semibold text-ink">Choisissez une conversation</p>
              <p className="mt-1">Les messages reçus sur vos numéros WhatsApp Business arrivent ici, rattachés à la fiche du prospect quand son numéro est connu.</p>
              <p className="mt-3">Pour écrire à un prospect : bouton <b>Message</b> sur sa fiche ou dans les listes de prospects.</p>
            </div>
          </section>
        )}
      </div>
    </>
  );
}

function title(c: Pick<ConversationRow, "prospect_name" | "profile_name" | "wa_id">) {
  return c.prospect_name ?? c.profile_name ?? formatWaId(c.wa_id);
}

function threadAi(numbers: { id: string; ai_enabled: boolean }[], c: ConversationRow) {
  return numbers.find((n) => n.id === c.number_id)?.ai_enabled ?? false;
}

function shortTime(iso: string) {
  const d = new Date(iso);
  return Date.now() - d.getTime() < 20 * 3600 * 1000 && new Date().toDateString() === d.toDateString() ? fmtHour(iso) : fmtDate(iso, { day: "numeric", month: "short" });
}

function WindowChip({ at }: { at: string | null }) {
  const left = windowMinutesLeft(at);
  if (!left) return <span className="chip bg-softer text-muted" title="Le contact n'a pas écrit depuis plus de 24 h : seul un modèle validé peut être envoyé.">Fenêtre fermée · modèle requis</span>;
  const h = Math.floor(left / 60);
  return <span className="chip bg-good-bg text-good" title="Messages libres possibles jusqu'à 24 h après le dernier message du contact.">Réponse libre encore {h ? `${h} h` : `${left} min`}</span>;
}

const TICKS: Record<string, { t: string; cls: string; label: string }> = {
  pending: { t: "🕓", cls: "text-muted", label: "En attente" },
  sent: { t: "✓", cls: "text-muted", label: "Envoyé" },
  delivered: { t: "✓✓", cls: "text-muted", label: "Distribué" },
  read: { t: "✓✓", cls: "text-main", label: "Lu" },
  failed: { t: "⚠", cls: "text-bad", label: "Échec" },
};

function Bubble({ m, author }: { m: WaMessage; author: string | null }) {
  const out = m.direction === "out";
  const media = m.media_id ? `/api/whatsapp/media/${m.id}` : null;
  const tick = out ? TICKS[m.status] : null;
  const origin = m.ai_generated ? "Agent IA" : m.automation_id ? "Automatisation" : m.campaign_id ? "Campagne" : author;
  if (m.kind === "reaction") {
    return <div className={`flex ${out ? "justify-end" : "justify-start"}`}><span className="text-xs text-muted">a réagi {m.body ?? ""}</span></div>;
  }
  return (
    <div className={`flex ${out ? "justify-end" : "justify-start"}`}>
      <div className={`max-w-[85%] rounded-2xl px-3 py-2 text-sm shadow-sm sm:max-w-[70%] ${out ? (m.status === "failed" ? "border border-bad bg-bad-bg" : "bg-[#dcf8e6]") : "bg-white"}`}>
        {m.template_name && <div className="mb-1 text-[10px] font-semibold uppercase tracking-wide text-muted">Modèle · {m.template_name}</div>}
        {media && m.kind === "image" && (
          <a href={media} target="_blank" rel="noreferrer">
            <img src={media} alt={m.body ?? "Photo"} className="mb-1 max-h-72 rounded-lg" loading="lazy" />
          </a>
        )}
        {media && m.kind === "sticker" && <img src={media} alt="Autocollant" className="mb-1 h-28 w-28" loading="lazy" />}
        {media && m.kind === "audio" && <audio controls src={media} className="mb-1 max-w-full" preload="none" />}
        {media && m.kind === "video" && <video controls src={media} className="mb-1 max-h-72 rounded-lg" preload="none" />}
        {media && m.kind === "document" && (
          <a href={media} className="mb-1 flex items-center gap-2 rounded-lg bg-softer px-2 py-1.5 text-xs font-semibold text-cta hover:underline">📄 {m.media_name ?? "Document"}</a>
        )}
        {m.body && !(m.kind === "document" && m.body === m.media_name) && <p className="whitespace-pre-wrap break-words">{m.kind === "location" ? `📍 ${m.body}` : m.body}</p>}
        {m.kind === "unsupported" && <p className="italic text-muted">Message non pris en charge (à ouvrir dans WhatsApp).</p>}
        {m.status === "failed" && m.error && <p className="mt-1 text-xs text-bad">{m.error}</p>}
        <div className="mt-0.5 flex items-center justify-end gap-1.5 text-[10px] text-muted">
          {out && origin && <span>{origin}</span>}
          <span>{fmtHour(m.created_at)}</span>
          {tick && <span className={tick.cls} title={tick.label}>{tick.t}</span>}
        </div>
      </div>
    </div>
  );
}

