import { PageHeader } from "@/components/PageHeader";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { listNumbers, listTemplates } from "@/lib/whatsapp/data";
import { TEMPLATE_STATUS } from "@/lib/whatsapp/templates";
import { WaEmpty, WaTabs } from "@/components/whatsapp/WaTabs";
import { DeleteTemplateButton, SyncTemplatesButton, TemplateForm } from "@/components/whatsapp/TemplatesClient";
import { relativeDay } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function WaTemplates() {
  const v = (await getViewer())!;
  const admin = v.role !== "member";
  const numbers = await listNumbers(v.workspace.id);
  const templates = numbers.length ? await listTemplates(v.workspace.id) : [];
  const wabaLabel = (waba: string) => numbers.filter((n) => n.waba_id === waba).map((n) => n.label).join(", ") || waba;
  const lastSync = templates.map((t) => t.synced_at).filter(Boolean).sort().at(-1);

  return (
    <>
      <PageHeader title="WhatsApp" subtitle="Modèles de messages validés par Meta">{numbers.length > 0 && !isDemo && <SyncTemplatesButton />}</PageHeader>
      <WaTabs current="modeles" />
      {!numbers.length ? (
        <WaEmpty admin={admin} />
      ) : (
        <div className="grid gap-5 lg:grid-cols-[1.3fr_1fr]">
          <section className="card p-5">
            <h2 className="font-bold">Modèles ({templates.length})</h2>
            <p className="mt-1 text-xs text-muted">
              Obligatoires pour écrire en premier ou relancer après 24 h sans message du contact. Meta les valide en quelques minutes (parfois 24 h).
              {lastSync ? ` Dernière synchronisation : ${relativeDay(lastSync).toLowerCase()}.` : ""}
            </p>
            {!templates.length && <p className="mt-4 text-sm text-muted">Aucun modèle. Synchronisez ceux déjà créés chez Meta, ou créez-en un.</p>}
            <ul className="mt-3 divide-y divide-line">
              {templates.map((t) => {
                const st = TEMPLATE_STATUS[t.status] ?? { label: t.status, tone: "bg-softer text-muted" };
                return (
                  <li key={t.id} className="py-4">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div className="flex flex-wrap items-center gap-2">
                        <span className="font-mono text-sm font-semibold">{t.name}</span>
                        <span className="chip bg-softer text-muted">{t.language}</span>
                        <span className={`chip ${st.tone}`}>{st.label}</span>
                        {t.category && <span className="chip bg-softer text-muted">{t.category === "MARKETING" ? "Marketing" : t.category === "UTILITY" ? "Service" : t.category}</span>}
                      </div>
                      {admin && <DeleteTemplateButton id={t.id} name={t.name} />}
                    </div>
                    {t.header && <p className="mt-2 text-sm font-semibold">{t.header}</p>}
                    <p className="mt-1 whitespace-pre-wrap rounded-xl bg-[#dcf8e6] p-3 text-sm">{t.body}</p>
                    {(t.footer || t.buttons.length > 0) && (
                      <div className="mt-1 flex flex-wrap items-center gap-1.5 text-xs text-muted">
                        {t.footer && <span>{t.footer}</span>}
                        {t.buttons.map((b) => <span key={b.text} className="chip border border-line bg-white text-cta">{b.text}</span>)}
                      </div>
                    )}
                    <div className="mt-1 text-xs text-muted">
                      {t.var_count} variable{t.var_count > 1 ? "s" : ""} · compte {wabaLabel(t.waba_id)}
                      {t.rejected_reason && <span className="text-bad"> · Refusé : {t.rejected_reason}</span>}
                    </div>
                  </li>
                );
              })}
            </ul>
          </section>
          <section className="card p-5">
            <h2 className="font-bold">Nouveau modèle</h2>
            {admin && !isDemo ? (
              <div className="mt-4">
                <TemplateForm numbers={numbers.map((n) => ({ id: n.id, label: n.label }))} />
              </div>
            ) : (
              <p className="mt-2 text-sm text-muted">Seuls les administrateurs créent des modèles.</p>
            )}
            <div className="mt-5 rounded-xl bg-softer p-3 text-xs text-muted">
              <b className="text-ink-2">Conseils pour être validé :</b> présentez-vous, donnez une raison claire de contacter, pas de majuscules ni d&apos;emojis en excès, et proposez de ne plus être contacté (ex. « Répondez STOP »). Les contacts qui répondent STOP sont automatiquement exclus des campagnes et relances.
            </div>
          </section>
        </div>
      )}
    </>
  );
}
