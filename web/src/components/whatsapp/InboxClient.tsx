"use client";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { useEffect, useRef, useState, useTransition } from "react";
import {
  assignWaConversation,
  createProspectFromWa,
  linkWaConversation,
  markWaRead,
  searchProspectsToLink,
  sendWaTemplate,
  sendWaText,
  setWaAiPaused,
  setWaConversationStatus,
  suggestWaReply,
} from "@/app/whatsapp-actions";
import { Modal, NotesButton, ProspectStatusSelect } from "@/components/ProspectStatus";
import { fillTemplate } from "@/lib/whatsapp/util";

/** Garde la conversation en bas quand un message arrive (sauf si l'utilisateur relit plus haut). */
export function ScrollToEnd({ count }: { count: number }) {
  const first = useRef(true);
  useEffect(() => {
    const el = document.getElementById("wa-thread");
    if (!el) return;
    const nearBottom = el.scrollHeight - el.scrollTop - el.clientHeight < 160;
    if (first.current || nearBottom) el.scrollTop = el.scrollHeight;
    first.current = false;
  }, [count]);
  return null;
}

export function MarkRead({ id }: { id: string }) {
  useEffect(() => {
    markWaRead(id).catch(() => undefined);
  }, [id]);
  return null;
}

type Tpl = { id: string; name: string; language: string; body: string; var_count: number };

export function Composer({ conversationId, windowOpen, templates, defaults }: { conversationId: string; windowOpen: boolean; templates: Tpl[]; defaults: { prenom: string; nom: string; expediteur: string } }) {
  const router = useRouter();
  const [text, setText] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const [suggesting, setSuggesting] = useState(false);
  const [tplOpen, setTplOpen] = useState(false);

  useEffect(() => {
    setText("");
    setError(null);
  }, [conversationId]);

  const send = () =>
    start(async () => {
      setError(null);
      const r = await sendWaText(conversationId, text);
      if (r?.error) return setError(r.error);
      setText("");
      router.refresh();
    });

  const suggest = async () => {
    setSuggesting(true);
    setError(null);
    const r = await suggestWaReply(conversationId);
    setSuggesting(false);
    if (r.error) setError(r.error);
    else if (r.text) setText(r.text);
  };

  return (
    <div className="border-t border-line bg-white p-3">
      {!windowOpen && (
        <p className="mb-2 rounded-xl bg-warn-bg px-3 py-2 text-xs text-warn">
          Le contact n&apos;a pas écrit depuis plus de 24 h : WhatsApp n&apos;autorise qu&apos;un <b>modèle validé</b> pour reprendre contact. Dès qu&apos;il répond, vous pouvez écrire librement pendant 24 h.
        </p>
      )}
      <textarea
        value={text}
        onChange={(e) => setText(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === "Enter" && (e.metaKey || e.ctrlKey) && windowOpen && text.trim()) send();
        }}
        rows={3}
        maxLength={4096}
        disabled={!windowOpen}
        placeholder={windowOpen ? "Votre message… (Ctrl + Entrée pour envoyer)" : "Réponse libre indisponible : envoyez un modèle"}
        className="input resize-y text-sm disabled:bg-softer"
      />
      {error && <p className="mt-1 text-sm text-bad">{error}</p>}
      <div className="mt-2 flex flex-wrap items-center gap-2">
        <button type="button" disabled={!windowOpen || !text.trim() || pending} onClick={send} className="btn py-1.5 text-sm text-white disabled:opacity-50" style={{ background: "#1faa59" }}>
          {pending ? "Envoi…" : "Envoyer"}
        </button>
        <button type="button" disabled={suggesting} onClick={suggest} className="inline-flex items-center gap-1 rounded-full border border-[#6a4ce2] px-3 py-1.5 text-sm font-semibold text-[#5a3fd0] hover:bg-[#f2effd] disabled:opacity-50" title="L'IA propose une réponse à partir de la conversation, du contexte IA et de la base de connaissances. Rien n'est envoyé.">
          ✨ {suggesting ? "Rédaction…" : "Suggérer une réponse"}
        </button>
        <button type="button" onClick={() => setTplOpen(true)} className="btn btn-ghost py-1.5 text-sm">
          Envoyer un modèle
        </button>
      </div>
      <TemplateModal open={tplOpen} onClose={() => setTplOpen(false)} conversationId={conversationId} templates={templates} defaults={defaults} onSent={() => router.refresh()} />
    </div>
  );
}

function TemplateModal({ open, onClose, conversationId, templates, defaults, onSent }: { open: boolean; onClose: () => void; conversationId: string; templates: Tpl[]; defaults: { prenom: string; nom: string; expediteur: string }; onSent: () => void }) {
  const [id, setId] = useState(templates[0]?.id ?? "");
  const t = templates.find((x) => x.id === id);
  const [vals, setVals] = useState<string[]>([]);
  const [error, setError] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    // Valeurs proposées : prénom, nom de l'entreprise, puis votre prénom (modifiables)
    const guess = [defaults.prenom, defaults.nom, defaults.expediteur];
    setVals(Array.from({ length: t?.var_count ?? 0 }, (_, i) => guess[i] ?? ""));
  }, [t?.id, t?.var_count, defaults.prenom, defaults.nom, defaults.expediteur]);
  return (
    <Modal open={open} onClose={onClose} title="Envoyer un modèle validé">
      {!templates.length ? (
        <div className="mt-3 space-y-3 text-sm">
          <p className="text-muted">Aucun modèle approuvé pour ce numéro. Créez-en un, puis attendez sa validation par Meta (quelques minutes à 24 h).</p>
          <Link href="/whatsapp/modeles" className="btn btn-primary">Gérer les modèles</Link>
        </div>
      ) : (
        <div className="mt-3 space-y-3">
          <select value={id} onChange={(e) => setId(e.target.value)} className="input text-sm" aria-label="Modèle">
            {templates.map((x) => (
              <option key={x.id} value={x.id}>{x.name} ({x.language})</option>
            ))}
          </select>
          {vals.map((val, i) => (
            <label key={i} className="block space-y-1">
              <span className="label">Variable {`{{${i + 1}}}`}</span>
              <input value={val} onChange={(e) => setVals((v) => v.map((x, k) => (k === i ? e.target.value : x)))} className="input text-sm" maxLength={200} />
            </label>
          ))}
          {t && <p className="whitespace-pre-wrap rounded-xl bg-[#dcf8e6] p-3 text-sm">{fillTemplate(t.body, vals)}</p>}
          {error && <p className="text-sm text-bad">{error}</p>}
          <button
            type="button"
            disabled={pending || !t}
            onClick={() =>
              start(async () => {
                setError(null);
                const r = await sendWaTemplate(conversationId, id, vals);
                if (r?.error) return setError(r.error);
                onClose();
                onSent();
              })
            }
            className="btn w-full justify-center text-white disabled:opacity-50"
            style={{ background: "#1faa59" }}
          >
            {pending ? "Envoi…" : "Envoyer le modèle"}
          </button>
        </div>
      )}
    </Modal>
  );
}

type SideConv = {
  id: string;
  prospect_source: "recrutement" | "maps" | null;
  prospect_id: string | null;
  prospect_name: string | null;
  prospect_status: string | null;
  profile_name: string | null;
  assigned_to: string | null;
  status: "open" | "closed";
  ai_paused: boolean;
  ai_handoff_reason: string | null;
  ai_reply_count: number;
};

export function ThreadSide({ conversation: c, agent, members }: { conversation: SideConv; agent: { enabled: boolean; max: number }; members: { id: string; name: string }[] }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  const run = (fn: () => Promise<{ error?: string } | null | void>) =>
    start(async () => {
      setError(null);
      const r = await fn();
      if (r && "error" in r && r.error) setError(r.error);
      router.refresh();
    });

  return (
    <aside className="space-y-4">
      <section className="card p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Prospect</h3>
        {c.prospect_id && c.prospect_source ? (
          <div className="mt-2 space-y-2">
            <Link href={c.prospect_source === "recrutement" ? `/prospects/${c.prospect_id}` : `/prospects-maps?q=${encodeURIComponent(c.prospect_name ?? "")}`} className="block font-semibold hover:text-cta">
              {c.prospect_name ?? "Prospect"} <span className="text-xs font-normal text-muted">· {c.prospect_source === "recrutement" ? "Recrutement" : "Maps"}</span>
            </Link>
            {c.prospect_status && <ProspectStatusSelect source={c.prospect_source} id={c.prospect_id} status={c.prospect_status} className="input w-full text-sm font-semibold" />}
            <div className="flex items-center justify-between">
              <NotesButton source={c.prospect_source} id={c.prospect_id} name={c.prospect_name ?? "Prospect"} />
              <button type="button" disabled={pending} onClick={() => run(() => linkWaConversation(c.id, null, null))} className="text-xs text-muted hover:text-bad">Détacher</button>
            </div>
          </div>
        ) : (
          <LinkProspect conversationId={c.id} profileName={c.profile_name} onDone={() => router.refresh()} />
        )}
      </section>

      <section className="card space-y-2 p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Agent IA</h3>
        {!agent.enabled ? (
          <p className="text-xs text-muted">Désactivé pour ce numéro. <Link href="/reglages/whatsapp" className="text-cta hover:underline">Réglages › WhatsApp</Link></p>
        ) : c.ai_paused ? (
          <>
            <p className="text-sm"><span className="chip bg-warn-bg text-warn">Un humain a la main</span></p>
            {c.ai_handoff_reason && <p className="text-xs text-muted">Raison : {c.ai_handoff_reason}</p>}
            <button type="button" disabled={pending} onClick={() => run(() => setWaAiPaused(c.id, false))} className="btn btn-ghost w-full justify-center py-1.5 text-sm">Rendre la main à l&apos;IA</button>
          </>
        ) : (
          <>
            <p className="text-sm"><span className="chip bg-soft text-cta">Répond automatiquement</span></p>
            <p className="text-xs text-muted">{c.ai_reply_count} / {agent.max} réponses automatiques dans cette conversation.</p>
            <button type="button" disabled={pending} onClick={() => run(() => setWaAiPaused(c.id, true))} className="btn btn-primary w-full justify-center py-1.5 text-sm">Reprendre la main</button>
          </>
        )}
      </section>

      <section className="card space-y-2 p-4">
        <h3 className="text-xs font-semibold uppercase tracking-wide text-muted">Suivi</h3>
        <label className="block space-y-1">
          <span className="label">Attribuée à</span>
          <select value={c.assigned_to ?? ""} disabled={pending} onChange={(e) => run(() => assignWaConversation(c.id, e.target.value || null))} className="input text-sm">
            <option value="">Personne</option>
            {members.map((m) => <option key={m.id} value={m.id}>{m.name}</option>)}
          </select>
        </label>
        <button type="button" disabled={pending} onClick={() => run(() => setWaConversationStatus(c.id, c.status === "open" ? "closed" : "open"))} className="btn btn-ghost w-full justify-center py-1.5 text-sm">
          {c.status === "open" ? "Marquer comme terminée" : "Rouvrir la conversation"}
        </button>
        {error && <p className="text-xs text-bad">{error}</p>}
      </section>
    </aside>
  );
}

function LinkProspect({ conversationId, profileName, onDone }: { conversationId: string; profileName: string | null; onDone: () => void }) {
  const [q, setQ] = useState("");
  const [results, setResults] = useState<Awaited<ReturnType<typeof searchProspectsToLink>>>([]);
  const [name, setName] = useState(profileName ?? "");
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  useEffect(() => {
    if (q.trim().length < 2) return setResults([]);
    const t = setTimeout(() => searchProspectsToLink(q).then(setResults, () => setResults([])), 250);
    return () => clearTimeout(t);
  }, [q]);
  return (
    <div className="mt-2 space-y-3">
      <p className="text-xs text-muted">Numéro inconnu : rattachez-le à un prospect existant ou créez-en un.</p>
      <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Rechercher un prospect…" className="input text-sm" aria-label="Rechercher un prospect" />
      {results.length > 0 && (
        <ul className="max-h-48 divide-y divide-line overflow-y-auto rounded-xl border border-line">
          {results.map((r) => (
            <li key={`${r.source}-${r.id}`}>
              <button type="button" disabled={pending} onClick={() => start(async () => { await linkWaConversation(conversationId, r.source, r.id); onDone(); })} className="block w-full px-3 py-2 text-left text-sm hover:bg-softer">
                <span className="font-semibold">{r.name}</span>
                {r.detail && <span className="block text-xs text-muted">{r.detail}</span>}
              </button>
            </li>
          ))}
        </ul>
      )}
      <div className="space-y-1.5 border-t border-line pt-3">
        <input value={name} onChange={(e) => setName(e.target.value)} placeholder="Nom de la société" className="input text-sm" aria-label="Nom du nouveau prospect" />
        <button
          type="button"
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await createProspectFromWa(conversationId, name);
              setInfo(r?.error ?? r?.message ?? null);
              onDone();
            })
          }
          className="btn btn-ghost w-full justify-center py-1.5 text-sm"
        >
          Créer le prospect (Maps)
        </button>
        {info && <p className="text-xs text-muted">{info}</p>}
      </div>
    </div>
  );
}
