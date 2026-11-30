import Link from "next/link";
import { notFound } from "next/navigation";
import { Suspense } from "react";
import { getAiSettings, getCall } from "@/lib/data";
import { PageHeader } from "@/components/PageHeader";
import { OutcomeBadge } from "@/components/Badges";
import { fmtDate, fmtDuration, fmtHour } from "@/lib/format";
import { CallView } from "./CallView";
import { CallActions } from "./CallActions";
import { AutoRefresh } from "./AutoRefresh";
import { CallTypePicker } from "./CallTypePicker";

export default async function CallPage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const call = await getCall(id);
  if (!call) notFound();
  const ai = await getAiSettings(call.workspace_id);

  return (
    <>
      <div className="mb-2 text-sm text-muted">
        <Link href="/appels" className="hover:text-cta">Appels</Link>
        {call.prospect_company && <> / {call.prospect_company}</>}
      </div>
      <PageHeader title={call.title}>
        <CallActions id={call.id} isExample={call.is_example} />
      </PageHeader>
      <div className="-mt-3 mb-6 flex flex-wrap items-center gap-2 text-sm text-ink-2">
        <CallTypePicker id={call.id} value={call.call_type} types={ai.call_types} disabled={call.is_example} />
        {call.is_example && <span className="chip bg-soft text-cta">Appel d&apos;exemple</span>}
        {call.prospect_name && (
          <span className="chip border border-line bg-white">
            {call.prospect_name}{call.prospect_company && ` · ${call.prospect_company}`}
          </span>
        )}
        <span>{fmtDate(call.started_at)} · {fmtHour(call.started_at)}</span>
        <span>· {fmtDuration(call.duration_sec)}</span>
        <OutcomeBadge call={call} />
      </div>

      {call.status === "ready" && call.analysis ? (
        <Suspense>
          <CallView call={call} />
        </Suspense>
      ) : (
        <section className="card p-10 text-center">
          {call.status === "failed" ? (
            <>
              <h2 className="text-lg font-bold text-bad">L&apos;analyse a échoué</h2>
              <p className="mt-2 text-sm text-muted">{(call as { error?: string }).error ?? "Erreur inconnue."}</p>
            </>
          ) : (
            <>
              <div className="bg-flugia mx-auto h-10 w-10 animate-spin rounded-full [mask:radial-gradient(farthest-side,transparent_60%,#000_61%)]" />
              {call.status === "recording" ? (
                <>
                  <h2 className="mt-4 text-lg font-bold">Enregistrement en cours</h2>
                  <p className="mt-2 text-sm text-muted">
                    L&apos;extension enregistre la réunion. L&apos;appel sera envoyé et analysé automatiquement à la fin (bouton Terminer, réunion quittée ou onglet fermé).
                  </p>
                </>
              ) : (
                <>
                  <h2 className="mt-4 text-lg font-bold">Analyse en cours</h2>
                  <p className="mt-2 text-sm text-muted">Transcription, résumé et coaching arrivent dans quelques minutes. Cette page se met à jour toute seule.</p>
                </>
              )}
              <AutoRefresh />
            </>
          )}
        </section>
      )}
    </>
  );
}
