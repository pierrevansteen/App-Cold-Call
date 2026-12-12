import Link from "next/link";
import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { relativeDay } from "@/lib/format";
import { ImportActions, ImportForm, ImportProgress, LeadCard, type LeadView } from "./FacebookClient";

export const dynamic = "force-dynamic";
// L'import se poursuit en arrière-plan après la réponse (after()).
export const maxDuration = 300;

const STEPS = [
  { key: "extraction", label: "Récupération des commentaires" },
  { key: "tri", label: "Tri entreprises / particuliers" },
  { key: "enrichissement", label: "Recherche des sites et pages LinkedIn" },
  { key: "redaction", label: "Rédaction des messages" },
  { key: "termine", label: "Terminé" },
] as const;
const STEP_LABEL: Record<string, string> = { ...Object.fromEntries(STEPS.map((s) => [s.key, s.label])), erreur: "Interrompu" };
const VIEWS = [
  { key: "a_valider", label: "À valider" },
  { key: "envoye", label: "Envoyés" },
  { key: "ecarte", label: "Écartés" },
] as const;

type ImportRow = {
  id: string;
  post_url: string;
  topic: string | null;
  status: string;
  comments_total: number;
  pros_kept: number;
  individuals_skipped: number;
  last_error: string | null;
  created_at: string;
  updated_at: string;
};

export default async function ProspectsFacebook({ searchParams }: { searchParams: Promise<{ import?: string; vue?: string }> }) {
  const sp = await searchParams;
  const v = (await getViewer())!;
  let imports: ImportRow[] = [];
  let connected = false;
  if (!isDemo) {
    const sb = await supabaseServer();
    const [{ data }, { data: integ }] = await Promise.all([
      sb.from("fb_imports").select("id,post_url,topic,status,comments_total,pros_kept,individuals_skipped,last_error,created_at,updated_at").eq("workspace_id", v.workspace.id).order("created_at", { ascending: false }).limit(20),
      // Les membres ne lisent pas la table des intégrations (RLS admin) : simple vérification de présence, sans le jeton
      supabaseAdmin().from("integrations").select("provider").eq("workspace_id", v.workspace.id).eq("provider", "apify").maybeSingle(),
    ]);
    imports = (data ?? []) as ImportRow[];
    connected = !!integ;
  }
  const current = imports.find((i) => i.id === sp.import) ?? imports[0];
  const view = VIEWS.some((x) => x.key === sp.vue) ? (sp.vue as LeadView["status"]) : "a_valider";

  let leads: LeadView[] = [];
  const counts: Record<string, number> = { a_valider: 0, envoye: 0, ecarte: 0 };
  if (current) {
    const sb = await supabaseServer();
    const { data } = await sb
      .from("fb_leads")
      .select("id,author_name,author_url,comment_text,business_name,activity,city,website,linkedin_url,email,enrich_status,draft_subject,draft_body,linkedin_note,status,sent_channel")
      .eq("import_id", current.id)
      .order("created_at", { ascending: true });
    const all = (data ?? []) as LeadView[];
    for (const l of all) counts[l.status]++;
    // Les plus faciles à contacter d'abord : adresse e-mail, puis LinkedIn, puis site
    const score = (l: LeadView) => (l.email ? 4 : 0) + (l.linkedin_url ? 2 : 0) + (l.website ? 1 : 0);
    leads = all.filter((l) => l.status === view).sort((a, b) => score(b) - score(a));
  }
  const running = !!current && !["termine", "erreur"].includes(current.status);
  // Import qui n'avance plus depuis 6 minutes (arrêt du serveur, délai dépassé) : « Reprendre »
  const stale = running && Date.now() - new Date(current.updated_at).getTime() > 6 * 60_000;
  const stepIndex = current ? STEPS.findIndex((s) => s.key === current.status) : -1;
  const href = (p: Record<string, string>) => `/prospects-facebook?${new URLSearchParams({ ...(current ? { import: current.id } : {}), ...p })}`;

  return (
    <>
      <PageHeader title="Prospects - Facebook" subtitle="Les entreprises qui ont commenté un post public, avec leur site, leur page LinkedIn et un message prêt à valider" />

      {isDemo && <p className="mb-4 rounded-xl bg-warn-bg p-3 text-sm text-warn">Prospects - Facebook a besoin de la base de données : indisponible en mode démo.</p>}
      {!isDemo && !connected && (
        <p className="mb-4 rounded-xl bg-warn-bg p-3 text-sm text-warn">
          Pour lire les commentaires, connectez un compte Apify (offre gratuite : 5 $ de crédits par mois) dans{" "}
          <Link href="/reglages/integrations" className="underline">Réglages › Intégrations</Link>.
        </p>
      )}

      <ImportForm disabled={isDemo || !connected} />

      {imports.length > 0 && (
        <nav className="mt-6 flex gap-2 overflow-x-auto pb-1" aria-label="Imports">
          {imports.map((i) => (
            <Link key={i.id} href={`/prospects-facebook?import=${i.id}`} className={`shrink-0 rounded-xl border px-3 py-2 text-xs ${i.id === current?.id ? "border-cta bg-soft text-cta" : "border-line bg-white text-ink-2 hover:border-cta"}`}>
              <div className="max-w-56 truncate font-semibold">{i.topic || i.post_url.replace(/^https:\/\/(www\.)?/, "")}</div>
              <div className="text-muted">{relativeDay(i.created_at)} · {i.status === "termine" ? `${i.pros_kept} entreprise${i.pros_kept > 1 ? "s" : ""}` : STEP_LABEL[i.status]}</div>
            </Link>
          ))}
        </nav>
      )}

      {current && (
        <section className="mt-4">
          <ImportProgress running={running && !stale} />
          <div className="card p-5">
            <div className="flex flex-wrap items-start justify-between gap-3">
              <div className="min-w-0">
                <a href={current.post_url} target="_blank" rel="noopener noreferrer" className="block truncate text-sm font-semibold text-cta hover:underline">{current.topic || current.post_url}</a>
                <div className="mt-1 text-xs text-muted">
                  {current.comments_total.toLocaleString("fr-FR")} commentateur{current.comments_total > 1 ? "s" : ""} · {current.pros_kept} entreprise{current.pros_kept > 1 ? "s" : ""} gardée{current.pros_kept > 1 ? "s" : ""} · {current.individuals_skipped} particulier{current.individuals_skipped > 1 ? "s" : ""} écarté{current.individuals_skipped > 1 ? "s" : ""}
                </div>
              </div>
              <ImportActions id={current.id} canResume={current.status === "erreur" || stale} />
            </div>
            {current.status !== "termine" && (
              <ol className="mt-4 flex flex-wrap gap-2 text-xs">
                {STEPS.slice(0, -1).map((s, i) => {
                  const done = stepIndex > i;
                  const now = stepIndex === i;
                  return (
                    <li key={s.key} className={`chip ${done ? "bg-good-bg text-good" : now ? "bg-soft text-cta" : "bg-softer text-muted"}`}>
                      {done ? "✓ " : now ? "… " : ""}{s.label}
                    </li>
                  );
                })}
              </ol>
            )}
            {current.status === "erreur" && <p className="mt-3 rounded-xl bg-warn-bg p-3 text-sm text-warn">{current.last_error ?? "L'import s'est interrompu."} Cliquez sur « Reprendre » : ce qui est déjà fait n&apos;est pas refait.</p>}
            {stale && <p className="mt-3 rounded-xl bg-warn-bg p-3 text-sm text-warn">L&apos;import n&apos;avance plus. Cliquez sur « Reprendre ».</p>}
          </div>

          <div className="mt-4 flex gap-1 border-b border-line">
            {VIEWS.map((x) => (
              <Link key={x.key} href={href(x.key === "a_valider" ? {} : { vue: x.key })} className={`-mb-px border-b-2 px-3 py-2 text-sm font-medium ${x.key === view ? "border-cta text-cta" : "border-transparent text-muted hover:text-ink-2"}`}>
                {x.label} <span className="text-xs">({counts[x.key]})</span>
              </Link>
            ))}
          </div>

          {leads.length === 0 ? (
            <p className="card mt-4 p-8 text-center text-sm text-muted">
              {running ? "Les entreprises apparaissent ici au fur et à mesure (quelques minutes)." : view === "a_valider" ? "Aucune entreprise à valider." : "Rien ici pour l'instant."}
            </p>
          ) : (
            <div className="mt-4 grid gap-4 lg:grid-cols-2">
              {leads.map((l) => <LeadCard key={l.id} lead={l} />)}
            </div>
          )}
        </section>
      )}

      {!imports.length && !isDemo && connected && (
        <p className="mt-6 text-center text-sm text-muted">Collez l&apos;adresse d&apos;un post public (page d&apos;entreprise, groupe public) pour retrouver les entreprises qui l&apos;ont commenté.</p>
      )}
    </>
  );
}
