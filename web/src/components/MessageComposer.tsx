"use client";
import Link from "next/link";
import { useEffect, useState, useTransition } from "react";
import { generateProspectMessage, getMessageGoals } from "@/app/writer-actions";
import { addProspectNote } from "@/app/notes-actions";
import { Modal } from "@/components/ProspectStatus";
import { phoneKind, toInternational, whatsappLinks } from "@/lib/phone";

let goalsCache: Promise<string[]> | null = null;
const loadGoals = () => (goalsCache ??= getMessageGoals().catch((e) => ((goalsCache = null), Promise.reject(e))));

type Props = {
  source: "recrutement" | "maps";
  prospectId: string;
  prospectName: string;
  contactId?: string;
  phone: string | null | undefined;
  email: string | null | undefined;
  country: string | null | undefined;
  /** Numéro WhatsApp connecté par l'utilisateur (null = pas connecté). */
  whatsapp: string | null;
  /** WhatsApp Business connecté : propose d'ouvrir la conversation dans la boîte de réception de l'app. */
  waApi?: boolean;
  compact?: boolean;
};

/**
 * « Rédiger avec l'IA » : le commercial choisit le canal (e-mail ou WhatsApp), un ou plusieurs objectifs pré-configurés
 * et/ou écrit une note ; l'IA rédige le message à partir du contexte « IA & analyse » et de la fiche du prospect.
 * Le message reste modifiable, puis s'ouvre dans la messagerie ou WhatsApp (copie gardée dans les notes du prospect).
 */
export function MessageComposer(p: Props) {
  const intl = toInternational(p.phone, p.country);
  const mobile = phoneKind(p.phone, p.country) === "mobile" && !!intl;
  const [open, setOpen] = useState(false);
  const [channel, setChannel] = useState<"email" | "whatsapp">(mobile ? "whatsapp" : "email");
  const [goals, setGoals] = useState<string[] | null>(null);
  const [picked, setPicked] = useState<string[]>([]);
  const [note, setNote] = useState("");
  const [subject, setSubject] = useState("");
  const [body, setBody] = useState("");
  const [error, setError] = useState<string | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();

  useEffect(() => {
    if (open && !goals) loadGoals().then(setGoals, () => setGoals([]));
  }, [open, goals]);

  const generate = () =>
    start(async () => {
      setError(null);
      setInfo(null);
      const r = await generateProspectMessage(p.source, p.prospectId, { channel, goals: picked, note, contactId: p.contactId });
      if (r.error || !r.draft) return setError(r.error ?? "Rédaction impossible.");
      setSubject(r.draft.subject);
      setBody(r.draft.body);
    });

  /** Copie du message dans les notes du prospect, pour l'historique. */
  const keepCopy = (how: string) =>
    addProspectNote(p.source, p.prospectId, {
      kind: "comment",
      comment: `Message ${channel === "email" ? "e-mail" : "WhatsApp"} préparé avec l'IA (${how})${picked.length ? ` · objectifs : ${picked.join(", ")}` : ""}\n${channel === "email" && subject ? `Objet : ${subject}\n` : ""}${body}`,
    }).catch(() => undefined);

  /** Le message est aussi copié : si WhatsApp ne le reprend pas, il suffit de le coller (Cmd + V). */
  const openWhatsapp = (how: string) => {
    navigator.clipboard?.writeText(body).catch(() => undefined);
    keepCopy(`ouvert dans ${how}`);
    setInfo("Message copié : si WhatsApp ne l'affiche pas, collez-le dans la conversation (Cmd + V ou Ctrl + V).");
  };

  // Sauts de ligne au format des e-mails (CRLF), respectés par toutes les messageries
  const mailto = `mailto:${p.email ?? ""}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body.replace(/\n/g, "\r\n"))}`;
  const wa = intl ? whatsappLinks(intl, body) : null;
  const chip = (on: boolean) => `chip border px-3 py-1 ${on ? "border-cta bg-soft text-cta" : "border-line bg-white text-ink-2 hover:border-cta"}`;

  return (
    <>
      <button
        type="button"
        draggable={false}
        onClick={() => setOpen(true)}
        className={`inline-flex items-center gap-1 whitespace-nowrap rounded-full border border-[#6a4ce2] font-semibold text-[#5a3fd0] hover:bg-[#f2effd] ${p.compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"}`}
        title="Rédiger un e-mail ou un WhatsApp avec l'IA"
      >
        ✨ Rédiger avec l&apos;IA
      </button>
      <Modal open={open} onClose={() => setOpen(false)} title={`Message pour ${p.prospectName}`}>
        <div className="mt-3 max-h-[75vh] space-y-4 overflow-y-auto pr-1">
          <div className="flex gap-1 rounded-full border border-line bg-white p-1" role="group" aria-label="Canal">
            {(["email", "whatsapp"] as const).map((c) => (
              <button
                key={c}
                type="button"
                disabled={c === "whatsapp" && !mobile}
                onClick={() => setChannel(c)}
                className={`flex-1 rounded-full px-3 py-1.5 text-sm font-medium disabled:cursor-not-allowed disabled:opacity-40 ${channel === c ? "bg-cta text-white" : "text-ink-2 hover:text-cta"}`}
                title={c === "whatsapp" && !mobile ? "WhatsApp demande un numéro de mobile" : undefined}
              >
                {c === "email" ? "E-mail" : "WhatsApp"}
              </button>
            ))}
          </div>

          <div className="space-y-1.5">
            <span className="label">Objectifs du message</span>
            <div className="flex flex-wrap gap-1.5">
              {goals === null && <span className="text-xs text-muted">Chargement…</span>}
              {goals?.map((g) => (
                <button key={g} type="button" onClick={() => setPicked((x) => (x.includes(g) ? x.filter((y) => y !== g) : [...x, g]))} className={chip(picked.includes(g))} aria-pressed={picked.includes(g)}>
                  {g}
                </button>
              ))}
            </div>
          </div>

          <label className="flex flex-col gap-1.5">
            <span className="label">Note pour l&apos;IA <span className="font-normal text-muted">(facultatif si un objectif est choisi)</span></span>
            <textarea value={note} onChange={(e) => setNote(e.target.value)} rows={3} maxLength={1500} placeholder="Ex. : RDV jeudi 10 h en visio, rappeler qu'on a parlé de leur recrutement d'assistante" className="input text-sm" />
          </label>

          {error && <p className="text-sm text-bad">{error}</p>}
          <button type="button" disabled={pending || (!picked.length && !note.trim())} onClick={generate} className="btn btn-primary w-full justify-center disabled:opacity-50">
            {pending ? "Rédaction en cours…" : body ? "Rédiger une autre version" : "Rédiger avec l'IA"}
          </button>

          {body && (
            <div className="space-y-2 rounded-xl border border-line bg-softer p-3">
              {channel === "email" && (
                <label className="flex flex-col gap-1">
                  <span className="label">Objet</span>
                  <input value={subject} onChange={(e) => setSubject(e.target.value)} className="input text-sm" />
                </label>
              )}
              <label className="flex flex-col gap-1">
                <span className="label">Message <span className="font-normal text-muted">(modifiable)</span></span>
                <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={channel === "email" ? 10 : 6} className="input text-sm" />
              </label>
              <div className="flex flex-wrap gap-2">
                {channel === "email" ? (
                  <a href={mailto} onClick={() => keepCopy("ouvert dans la messagerie")} className="btn btn-primary py-1.5 text-sm">
                    Ouvrir dans ma messagerie{p.email ? "" : " (adresse à compléter)"}
                  </a>
                ) : (
                  <>
                  {p.waApi && intl && (
                    <Link
                      href={`/whatsapp/ouvrir?${new URLSearchParams({ source: p.source, id: p.prospectId, tel: `+${intl}`, ...(p.contactId ? { contact: p.contactId } : {}) })}`}
                      onClick={() => openWhatsapp("WhatsApp Business (boîte de réception FLUGIA)")}
                      className="btn py-1.5 text-sm text-white"
                      style={{ background: "#1faa59" }}
                      title="Ouvre la conversation dans l'onglet WhatsApp de l'app. Premier contact ou plus de 24 h sans réponse : WhatsApp impose un modèle validé."
                    >
                      WhatsApp Business
                    </Link>
                  )}
                  {p.whatsapp && wa ? (
                  <>
                    <a href={wa.app} target="_blank" rel="noopener noreferrer" onClick={() => openWhatsapp("application WhatsApp")} className="btn py-1.5 text-sm text-white" style={{ background: "#1faa59" }} title={`Depuis votre WhatsApp (${p.whatsapp})`}>
                      Ouvrir dans WhatsApp
                    </a>
                    <a href={wa.web} target="_blank" rel="noopener noreferrer" onClick={() => openWhatsapp("WhatsApp Web")} className="btn btn-ghost py-1.5 text-sm" title="WhatsApp dans le navigateur : le message est toujours pré-rempli">
                      WhatsApp Web
                    </a>
                  </>
                  ) : !p.waApi ? (
                    <Link href="/reglages/integrations" className="btn btn-ghost py-1.5 text-sm">Connecter mon WhatsApp</Link>
                  ) : null}
                  </>
                )}
                <button
                  type="button"
                  onClick={async () => {
                    await navigator.clipboard.writeText(channel === "email" && subject ? `${subject}\n\n${body}` : body);
                    keepCopy("copié");
                    setInfo("Copié. Une copie est gardée dans les notes du prospect.");
                  }}
                  className="btn btn-ghost py-1.5 text-sm"
                >
                  Copier
                </button>
              </div>
              {info && <p className="text-xs text-good">{info}</p>}
              <p className="text-xs text-muted">Relisez avant d&apos;envoyer : l&apos;IA peut se tromper. Les repères entre crochets, comme [date], sont à compléter.</p>
            </div>
          )}
        </div>
      </Modal>
    </>
  );
}
