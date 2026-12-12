"use client";
import { useRouter } from "next/navigation";
import { useActionState, useEffect, useState, useTransition } from "react";
import { deleteFacebookImport, resumeFacebookImport, saveLeadDraft, setLeadStatus, startFacebookImport } from "@/app/facebook-actions";

/** Formulaire « Analyser un post » : l'import démarre en arrière-plan, la page suit son avancement. */
export function ImportForm({ disabled }: { disabled: boolean }) {
  const router = useRouter();
  const [state, action, pending] = useActionState(startFacebookImport, null);
  useEffect(() => {
    if (state?.ok && state.id) router.push(`/prospects-facebook?import=${state.id}`);
  }, [state, router]);
  return (
    <form action={action} className="card space-y-3 p-5">
      <div className="flex flex-wrap gap-2">
        <input name="post_url" type="url" required disabled={disabled} placeholder="https://www.facebook.com/… (adresse du post public)" aria-label="Adresse du post Facebook" className="input min-w-0 flex-[3]" />
        <select name="country" defaultValue="be" disabled={disabled} className="input w-auto" aria-label="Pays des entreprises">
          <option value="be">Belgique</option>
          <option value="fr">France</option>
          <option value="lu">Luxembourg</option>
          <option value="ch">Suisse</option>
          <option value="ma">Maroc</option>
        </select>
      </div>
      <div className="flex flex-wrap gap-2">
        <input name="topic" maxLength={300} disabled={disabled} placeholder="De quoi parle le post ? (facultatif, aide l'IA à choisir l'angle)" aria-label="Sujet du post" className="input min-w-0 flex-[2]" />
        <input name="share_link" type="url" maxLength={500} disabled={disabled} placeholder="Lien à glisser dans les messages (facultatif)" aria-label="Lien à partager" className="input min-w-0 flex-[2]" />
        <button disabled={disabled || pending} className="btn btn-primary shrink-0 disabled:opacity-50">{pending ? "Lancement…" : "Analyser le post"}</button>
      </div>
      {state?.error && <p className="text-sm text-bad">{state.error}</p>}
      <p className="text-xs text-muted">
        Les particuliers sont écartés automatiquement et ne sont pas enregistrés. Seules les adresses génériques des entreprises (info@, contact@…) sont gardées, et rien n&apos;est envoyé sans votre validation.
      </p>
    </form>
  );
}

/** Recharge la page tant que l'import tourne. */
export function ImportProgress({ running }: { running: boolean }) {
  const router = useRouter();
  useEffect(() => {
    if (!running) return;
    const t = setInterval(() => router.refresh(), 8000);
    return () => clearInterval(t);
  }, [running, router]);
  return null;
}

export function ImportActions({ id, canResume }: { id: string; canResume: boolean }) {
  const router = useRouter();
  const [pending, start] = useTransition();
  const [error, setError] = useState<string | null>(null);
  return (
    <div className="flex items-center gap-3 text-sm">
      {canResume && (
        <button
          disabled={pending}
          onClick={() =>
            start(async () => {
              const r = await resumeFacebookImport(id);
              if (r?.error) setError(r.error);
              router.refresh();
            })
          }
          className="btn btn-ghost h-8 py-0"
        >
          {pending ? "Reprise…" : "Reprendre"}
        </button>
      )}
      <button
        disabled={pending}
        onClick={() => confirm("Supprimer cet import et les entreprises trouvées ?") && start(async () => { await deleteFacebookImport(id); router.push("/prospects-facebook"); })}
        className="text-muted hover:text-bad"
      >
        Supprimer
      </button>
      {error && <span className="text-bad">{error}</span>}
    </div>
  );
}

export interface LeadView {
  id: string;
  author_name: string;
  author_url: string | null;
  comment_text: string | null;
  business_name: string;
  activity: string | null;
  city: string | null;
  website: string | null;
  linkedin_url: string | null;
  email: string | null;
  enrich_status: "pending" | "done";
  draft_subject: string | null;
  draft_body: string | null;
  linkedin_note: string | null;
  status: "a_valider" | "envoye" | "ecarte";
  sent_channel: string | null;
}

const CHANNEL: Record<string, string> = { email: "par e-mail", linkedin: "sur LinkedIn", site: "via le site" };

/** Une entreprise trouvée : liens, brouillon modifiable, puis envoi par le commercial lui-même. */
export function LeadCard({ lead }: { lead: LeadView }) {
  const router = useRouter();
  const [subject, setSubject] = useState(lead.draft_subject ?? "");
  const [body, setBody] = useState(lead.draft_body ?? "");
  const [note, setNote] = useState(lead.linkedin_note ?? "");
  const [opened, setOpened] = useState<"email" | "linkedin" | "site" | null>(null);
  const [info, setInfo] = useState<string | null>(null);
  const [pending, start] = useTransition();
  const dirty = subject !== (lead.draft_subject ?? "") || body !== (lead.draft_body ?? "") || note !== (lead.linkedin_note ?? "");

  // Le brouillon arrive pendant que la page se recharge
  useEffect(() => {
    if (!dirty) {
      setSubject(lead.draft_subject ?? "");
      setBody(lead.draft_body ?? "");
      setNote(lead.linkedin_note ?? "");
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [lead.draft_subject, lead.draft_body, lead.linkedin_note]);

  const save = () => (dirty ? saveLeadDraft(lead.id, { subject, body, linkedin_note: note }) : Promise.resolve(null));
  const status = (s: LeadView["status"], channel?: "email" | "linkedin" | "site") =>
    start(async () => {
      await save();
      await setLeadStatus(lead.id, s, channel);
      setOpened(null);
      router.refresh();
    });

  const sendEmail = () =>
    start(async () => {
      await save();
      window.location.href = `mailto:${lead.email}?subject=${encodeURIComponent(subject)}&body=${encodeURIComponent(body)}`;
      setOpened("email");
    });
  const openLinkedin = () =>
    start(async () => {
      await save();
      await navigator.clipboard.writeText(note).catch(() => null);
      setInfo("Note copiée : collez-la dans l'invitation, ou dans un message à la page.");
      window.open(lead.linkedin_url!, "_blank", "noopener");
      setOpened("linkedin");
    });
  const openSite = () =>
    start(async () => {
      await save();
      await navigator.clipboard.writeText(body).catch(() => null);
      setInfo("Message copié : collez-le dans le formulaire de contact du site.");
      window.open(lead.website!, "_blank", "noopener");
      setOpened("site");
    });

  const drafting = !lead.draft_body;
  return (
    <article className={`card p-5 ${lead.status === "ecarte" ? "opacity-60" : ""}`}>
      <div className="flex flex-wrap items-start justify-between gap-2">
        <div className="min-w-0">
          <h3 className="font-semibold">{lead.business_name}</h3>
          <div className="text-xs text-muted">{[lead.activity, lead.city].filter(Boolean).join(" · ") || "Activité non précisée"}</div>
        </div>
        {lead.status === "envoye" && <span className="chip bg-good-bg text-good">Envoyé {lead.sent_channel ? CHANNEL[lead.sent_channel] : ""}</span>}
        {lead.status === "ecarte" && <span className="chip bg-soft text-muted">Écarté</span>}
      </div>

      <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-sm">
        {lead.website ? <a href={lead.website} target="_blank" rel="noopener noreferrer nofollow" className="text-cta hover:underline">Site web</a> : <span className="text-muted">{lead.enrich_status === "pending" ? "Recherche du site…" : "Site non trouvé"}</span>}
        {lead.linkedin_url ? <a href={lead.linkedin_url} target="_blank" rel="noopener noreferrer nofollow" className="text-cta hover:underline">LinkedIn</a> : lead.enrich_status === "done" && <span className="text-muted">LinkedIn non trouvé</span>}
        {lead.email ? <a href={`mailto:${lead.email}`} className="break-all hover:text-cta">{lead.email}</a> : lead.enrich_status === "done" && <span className="text-muted">Pas d&apos;adresse générique</span>}
        {lead.author_url && <a href={lead.author_url} target="_blank" rel="noopener noreferrer nofollow" className="text-muted hover:text-cta">Profil Facebook</a>}
      </div>

      {lead.comment_text && (
        <details className="mt-2 text-xs text-muted">
          <summary className="cursor-pointer">Contexte (privé, jamais cité dans le message)</summary>
          <p className="mt-1 whitespace-pre-line rounded-lg bg-softer p-2">{lead.author_name !== lead.business_name ? `${lead.author_name} : ` : ""}{lead.comment_text}</p>
        </details>
      )}

      {drafting ? (
        <p className="mt-4 text-sm text-muted">{lead.status === "ecarte" ? "" : "Rédaction du message en cours…"}</p>
      ) : (
        lead.status !== "ecarte" && (
          <div className="mt-4 space-y-2">
            <input value={subject} onChange={(e) => setSubject(e.target.value)} className="input text-sm font-semibold" aria-label="Objet de l'e-mail" />
            <textarea value={body} onChange={(e) => setBody(e.target.value)} rows={9} className="input text-sm leading-relaxed" aria-label="Message" />
            <label className="block text-xs text-muted">
              Note LinkedIn ({note.length}/300)
              <textarea value={note} onChange={(e) => setNote(e.target.value.slice(0, 300))} rows={3} className="input mt-1 text-sm" />
            </label>
          </div>
        )
      )}

      {lead.status !== "ecarte" && !drafting && (
        <div className="mt-3 flex flex-wrap items-center gap-2">
          {lead.email && <button disabled={pending} onClick={sendEmail} className="btn btn-primary h-9 py-0">Envoyer par e-mail</button>}
          {lead.linkedin_url && <button disabled={pending} onClick={openLinkedin} className="btn btn-ghost h-9 py-0">Copier pour LinkedIn</button>}
          {!lead.email && lead.website && <button disabled={pending} onClick={openSite} className="btn btn-ghost h-9 py-0">Copier pour le site</button>}
          {dirty && <button disabled={pending} onClick={() => start(async () => { await save(); router.refresh(); })} className="btn btn-ghost h-9 py-0">Enregistrer</button>}
          {opened && lead.status !== "envoye" && (
            <button disabled={pending} onClick={() => status("envoye", opened)} className="btn h-9 bg-good-bg py-0 text-good">C&apos;est envoyé ✓</button>
          )}
          <button disabled={pending} onClick={() => status(lead.status === "envoye" ? "a_valider" : "ecarte")} className="ml-auto text-xs text-muted hover:text-bad">
            {lead.status === "envoye" ? "Remettre à valider" : "Écarter"}
          </button>
        </div>
      )}
      {lead.status === "ecarte" && (
        <button disabled={pending} onClick={() => status("a_valider")} className="mt-3 text-xs text-muted hover:text-cta">Remettre à valider</button>
      )}
      {info && <p className="mt-2 text-xs text-good">{info}</p>}
    </article>
  );
}
