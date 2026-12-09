import { PageHeader } from "@/components/PageHeader";
import { getViewer, listMembers } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { listAutomations, listNumbers, listTemplates } from "@/lib/whatsapp/data";
import { ACTION_TYPES, TRIGGERS, type AutomationAction } from "@/lib/whatsapp/automations/rules";
import { STATUS_BY_KEY } from "@/lib/prospects/taxonomy";
import { WaEmpty, WaTabs } from "@/components/whatsapp/WaTabs";
import { AutomationEditor, AutomationRowActions } from "@/components/whatsapp/AutomationsClient";
import { relativeDay } from "@/lib/format";

export const dynamic = "force-dynamic";

export default async function WaAutomations() {
  const v = (await getViewer())!;
  const admin = v.role !== "member";
  const numbers = await listNumbers(v.workspace.id);
  const [rules, templates, members] = numbers.length ? await Promise.all([listAutomations(v.workspace.id), listTemplates(v.workspace.id, { approvedOnly: true }), listMembers(v.workspace.id)]) : [[], [], []];
  const tplName = Object.fromEntries(templates.map((t) => [t.id, t.name]));
  const who = Object.fromEntries(members.map((m) => [m.user_id, m.full_name || m.email]));
  const numberOpts = numbers.map((n) => ({ id: n.id, label: n.label }));
  const tplOpts = templates.map((t) => ({ id: t.id, name: t.name, language: t.language, var_count: t.var_count }));
  const memberOpts = members.map((m) => ({ id: m.user_id, label: m.full_name || m.email }));

  const describe = (a: AutomationAction) => {
    const label = ACTION_TYPES.find((t) => t.key === a.type)?.label ?? a.type;
    if (a.type === "status") return `${label} : ${STATUS_BY_KEY[a.status]?.label ?? a.status}`;
    if (a.type === "template") return `${label} : ${tplName[a.template_id] ?? "modèle non approuvé"}`;
    if (a.type === "assign") return `${label} ${who[a.user_id] ?? "?"}`;
    if (a.type === "reply" || a.type === "note") return `${label} : « ${a.text.slice(0, 60)}${a.text.length > 60 ? "…" : ""} »`;
    return label;
  };

  return (
    <>
      <PageHeader title="WhatsApp" subtitle="Automatisations : un déclencheur, jusqu'à trois actions" />
      <WaTabs current="automatisations" />
      {!numbers.length ? (
        <WaEmpty admin={admin} />
      ) : (
        <div className="space-y-5">
          <section className="card p-5">
            <p className="text-sm text-muted">
              Les automatisations passent <b>avant l&apos;agent IA</b> : si une règle envoie un message, l&apos;IA ne répond pas à ce message. Les relances « pas de réponse » partent chaque matin ; les contacts désinscrits (STOP) ne reçoivent jamais rien.
            </p>
            {admin && !isDemo ? <div className="mt-4"><AutomationEditor numbers={numberOpts} templates={tplOpts} members={memberOpts} /></div> : <p className="mt-3 text-xs text-muted">Seuls les administrateurs créent et modifient les automatisations.</p>}
          </section>

          {rules.map((r) => (
            <section key={r.id} className={`card p-5 ${r.active ? "" : "opacity-70"}`}>
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <h2 className="font-bold">{r.name}</h2>
                  <p className="mt-1 text-sm">
                    <span className="text-muted">Quand :</span> {TRIGGERS.find((t) => t.key === r.trigger)?.label}
                    {r.trigger === "keyword" && <span className="text-muted"> ({r.keywords.join(", ")})</span>}
                    {r.trigger === "no_reply" && <span className="text-muted"> ({Math.round(r.delay_hours / 24)} j)</span>}
                    <span className="text-muted"> · {r.number_id ? (numbers.find((n) => n.id === r.number_id)?.label ?? "numéro supprimé") : "tous les numéros"}</span>
                  </p>
                  <ol className="mt-1 list-decimal pl-5 text-sm">
                    {(r.actions as AutomationAction[]).map((a, i) => <li key={i}>{describe(a)}</li>)}
                  </ol>
                  <p className="mt-2 text-xs text-muted">{r.run_count} exécution{r.run_count > 1 ? "s" : ""}{r.last_run_at ? ` · dernière ${relativeDay(r.last_run_at).toLowerCase()}` : ""}</p>
                </div>
                {admin && <AutomationRowActions id={r.id} active={r.active} name={r.name} />}
              </div>
              {admin && <div className="mt-3"><AutomationEditor numbers={numberOpts} templates={tplOpts} members={memberOpts} rule={r} /></div>}
            </section>
          ))}
        </div>
      )}
    </>
  );
}
