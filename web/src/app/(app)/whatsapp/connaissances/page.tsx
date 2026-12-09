import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { listKnowledge, listKnowledgeSources, listNumbers, sourcePages } from "@/lib/whatsapp/data";
import { FILE_TYPES, MAX_PAGES } from "@/lib/whatsapp/agent/sources";
import { WaEmpty, WaTabs } from "@/components/whatsapp/WaTabs";
import { DeleteKnowledge, KnowledgeForm } from "@/components/whatsapp/SettingsClient";
import { AddSiteForm, SourceActions, UploadFilesForm } from "@/components/whatsapp/KnowledgeClient";
import { relativeDay } from "@/lib/format";

export const dynamic = "force-dynamic";
// La lecture d'un site continue en arrière-plan après la réponse.
export const maxDuration = 300;

const STATUS: Record<string, { label: string; tone: string }> = {
  pending: { label: "Lecture en cours", tone: "bg-soft text-cta" },
  ready: { label: "À jour", tone: "bg-good-bg text-good" },
  error: { label: "Erreur", tone: "bg-bad-bg text-bad" },
};

export default async function WaKnowledge() {
  const v = (await getViewer())!;
  const admin = v.role !== "member";
  const numbers = await listNumbers(v.workspace.id);
  const [sources, texts] = numbers.length ? await Promise.all([listKnowledgeSources(v.workspace.id), listKnowledge(v.workspace.id)]) : [[], []];
  const sites = sources.filter((s) => s.kind === "site");
  const files = sources.filter((s) => s.kind === "fichier");
  const pagesBySite = Object.fromEntries(await Promise.all(sites.map(async (s) => [s.id, await sourcePages(s.id)] as const)));
  const numberOpts = numbers.map((n) => ({ id: n.id, label: n.label }));
  const scope = (id: string | null) => (id ? (numbers.find((n) => n.id === id)?.label ?? "numéro supprimé") : "tous les numéros");
  const withRules = numbers.filter((n) => n.ai_instructions?.trim());

  return (
    <>
      <PageHeader title="WhatsApp" subtitle="Base de connaissances : ce que l'agent IA peut utiliser pour répondre" />
      <WaTabs current="connaissances" />
      {!numbers.length ? (
        <WaEmpty admin={admin} />
      ) : (
        <div className="space-y-5">
          <section className="card p-5 text-sm">
            <p>
              Pour chaque message reçu, l&apos;agent IA lit les passages de cette base les plus proches de la question : pages de votre site, documents et textes. S&apos;il n&apos;y trouve pas la réponse, il passe la main à un humain.
            </p>
            <p className="mt-2 rounded-xl bg-soft px-3 py-2 text-ink-2">
              <b>Les consignes passent toujours en premier.</b> Les consignes de chaque numéro (Réglages › WhatsApp › Agent IA) l&apos;emportent sur tout ce qui est ici : si elles interdisent de donner une information, par exemple les prix, l&apos;agent ne la donne pas, même si elle figure sur le site ou dans un document.
              {withRules.length ? ` Consignes actives : ${withRules.map((n) => n.label).join(", ")}.` : " Aucune consigne n'est encore définie."}{" "}
              <Link href="/reglages/whatsapp" className="text-cta hover:underline">Modifier les consignes</Link>
            </p>
            {isDemo && <p className="mt-2 text-warn">Indisponible en mode démo.</p>}
          </section>

          <section className="card p-5">
            <h2 className="font-bold">Sites internet</h2>
            <p className="mt-1 text-xs text-muted">Jusqu&apos;à {MAX_PAGES} pages par site (plan du site ou liens de la page d&apos;accueil), relues automatiquement chaque semaine.</p>
            <ul className="mt-3 divide-y divide-line">
              {sites.map((s) => {
                const st = STATUS[s.status];
                const pages = pagesBySite[s.id] ?? [];
                return (
                  <li key={s.id} className="py-3">
                    <div className="flex flex-wrap items-start justify-between gap-2">
                      <div>
                        <div className="flex flex-wrap items-center gap-2">
                          <a href={s.url ?? "#"} target="_blank" rel="noreferrer" className="font-semibold hover:text-cta">{s.name}</a>
                          <span className={`chip ${st.tone}`}>{st.label}</span>
                        </div>
                        <div className="text-xs text-muted">
                          {s.pages} page{s.pages > 1 ? "s" : ""} · {s.chars.toLocaleString("fr-FR")} caractères · {scope(s.number_id)}
                          {s.last_synced_at ? ` · lu ${relativeDay(s.last_synced_at).toLowerCase()}` : ""}
                        </div>
                        {s.last_error && <div className="mt-1 text-xs text-bad">{s.last_error}</div>}
                      </div>
                      {admin && <SourceActions id={s.id} name={s.name} site />}
                    </div>
                    {pages.length > 0 && (
                      <details className="mt-1">
                        <summary className="cursor-pointer text-xs text-cta">Pages lues</summary>
                        <ul className="mt-1 space-y-0.5 text-xs text-muted">
                          {pages.map((p, i) => (
                            <li key={i} className="truncate">{p.url ? <a href={p.url} target="_blank" rel="noreferrer" className="hover:text-cta">{p.title}</a> : p.title}</li>
                          ))}
                        </ul>
                      </details>
                    )}
                  </li>
                );
              })}
            </ul>
            {!sites.length && <p className="mb-3 text-sm text-muted">Aucun site.</p>}
            {admin && !isDemo && <div className="mt-3"><AddSiteForm numbers={numberOpts} /></div>}
          </section>

          <section className="card p-5">
            <h2 className="font-bold">Documents</h2>
            <p className="mt-1 text-xs text-muted">PDF, Word (.docx), texte, Markdown, CSV ou HTML · 4 Mo maximum par document, 10 à la fois. Les documents scannés (images) ne sont pas lisibles.</p>
            <ul className="mt-3 divide-y divide-line">
              {files.map((f) => (
                <li key={f.id} className="flex flex-wrap items-center justify-between gap-2 py-3">
                  <div>
                    <div className="text-sm font-semibold">📄 {f.name}</div>
                    <div className="text-xs text-muted">{f.chars.toLocaleString("fr-FR")} caractères · {scope(f.number_id)}{f.last_synced_at ? ` · ajouté ${relativeDay(f.last_synced_at).toLowerCase()}` : ""}</div>
                  </div>
                  {admin && <SourceActions id={f.id} name={f.name} site={false} />}
                </li>
              ))}
            </ul>
            {!files.length && <p className="mb-3 text-sm text-muted">Aucun document.</p>}
            {admin && !isDemo && <div className="mt-3"><UploadFilesForm numbers={numberOpts} accept={FILE_TYPES} /></div>}
          </section>

          <section className="card p-5">
            <h2 className="font-bold">Textes</h2>
            <p className="mt-1 text-xs text-muted">FAQ, réponses types, précisions absentes du site : à coller directement.</p>
            <ul className="mt-3 divide-y divide-line">
              {texts.map((d) => (
                <li key={d.id} className="py-3">
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div>
                      <div className="text-sm font-semibold">{d.title}</div>
                      <div className="text-xs text-muted">{d.content.length.toLocaleString("fr-FR")} caractères · {scope(d.number_id)}</div>
                    </div>
                    {admin && (
                      <span className="flex items-center gap-3">
                        <KnowledgeForm numbers={numberOpts} doc={d} />
                        <DeleteKnowledge id={d.id} title={d.title} />
                      </span>
                    )}
                  </div>
                </li>
              ))}
            </ul>
            {!texts.length && <p className="mb-3 text-sm text-muted">Aucun texte.</p>}
            {admin && !isDemo && <div className="mt-3"><KnowledgeForm numbers={numberOpts} /></div>}
            {!admin && <p className="mt-3 text-xs text-muted">Seuls les administrateurs modifient la base de connaissances.</p>}
          </section>
        </div>
      )}
    </>
  );
}
