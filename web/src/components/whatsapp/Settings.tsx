import Link from "next/link";
import { listMembers } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { listKnowledge, listNumbersWithMembers } from "@/lib/whatsapp/data";
import { CONTACT_COUNTRIES } from "@/lib/prospects/maps/origins";
import { AgentForm, DeleteKnowledge, KnowledgeForm, NumberForm, NumberRowActions } from "./SettingsClient";

const QUALITY: Record<string, { label: string; tone: string }> = {
  GREEN: { label: "Qualité élevée", tone: "bg-good-bg text-good" },
  YELLOW: { label: "Qualité moyenne", tone: "bg-warn-bg text-warn" },
  RED: { label: "Qualité faible", tone: "bg-bad-bg text-bad" },
};

function Card({ title, desc, children }: { title: string; desc?: React.ReactNode; children: React.ReactNode }) {
  return (
    <section className="card p-6">
      <h2 className="text-lg font-bold">{title}</h2>
      {desc && <p className="mt-1 text-sm text-muted">{desc}</p>}
      <div className="mt-5">{children}</div>
    </section>
  );
}

/** Réglages › WhatsApp : numéros WhatsApp Business, configuration Meta, agent IA par numéro, base de connaissances. */
export async function WhatsappSettings({ wsId, admin }: { wsId: string; admin: boolean }) {
  if (isDemo) return <Card title="WhatsApp Business"><p className="text-sm text-muted">Indisponible en mode démo : WhatsApp Business a besoin de la base de données.</p></Card>;
  const [numbers, members, docs] = await Promise.all([listNumbersWithMembers(wsId), listMembers(wsId), listKnowledge(wsId)]);
  const people = members.map((m) => ({ id: m.user_id, name: m.full_name || m.email }));
  const name = Object.fromEntries(people.map((p) => [p.id, p.name]));
  const appUrl = (process.env.NEXT_PUBLIC_APP_URL ?? "https://<votre-domaine>").replace(/\/$/, "");
  const env = {
    verify: !!process.env.WHATSAPP_VERIFY_TOKEN,
    secret: !!process.env.META_APP_SECRET,
    key: /^[0-9a-fA-F]{64}$/.test(process.env.WHATSAPP_ENCRYPTION_KEY ?? ""),
    ai: !!process.env.ANTHROPIC_API_KEY,
  };
  const ok = (b: boolean) => <span className={`chip ${b ? "bg-good-bg text-good" : "bg-bad-bg text-bad"}`}>{b ? "Configuré" : "Manquant"}</span>;

  return (
    <>
      <Card
        title="Numéros WhatsApp Business"
        desc={
          <>
            Numéros reliés à l&apos;API Cloud de Meta : leurs messages arrivent dans l&apos;onglet <Link href="/whatsapp" className="text-cta hover:underline">WhatsApp</Link>, et l&apos;agent IA peut y répondre. Votre numéro WhatsApp personnel (liens « Ouvrir dans WhatsApp ») se règle dans{" "}
            <Link href="/reglages/integrations" className="text-cta hover:underline">Intégrations</Link>.
          </>
        }
      >
        {!numbers.length && <p className="mb-4 text-sm text-muted">Aucun numéro connecté pour l&apos;instant.</p>}
        <ul className="space-y-3">
          {numbers.map((n) => (
            <li key={n.id} className="rounded-2xl border border-line p-4">
              <div className="flex flex-wrap items-start justify-between gap-3">
                <div>
                  <div className="font-semibold">
                    {n.label} <span className="font-normal text-muted">· {n.display_phone ?? n.phone_number_id}</span>
                  </div>
                  <div className="mt-1 flex flex-wrap gap-1">
                    {n.verified_name && <span className="chip bg-softer text-ink-2">{n.verified_name}</span>}
                    {n.quality_rating && QUALITY[n.quality_rating] && <span className={`chip ${QUALITY[n.quality_rating].tone}`}>{QUALITY[n.quality_rating].label}</span>}
                    {n.status === "error" && <span className="chip bg-bad-bg text-bad">Erreur</span>}
                    {n.status === "disabled" && <span className="chip bg-softer text-muted">Désactivé</span>}
                    {n.ai_enabled && <span className="chip bg-soft text-cta">Agent IA actif</span>}
                  </div>
                  <div className="mt-1.5 text-xs text-muted">Membres : {n.members.length ? n.members.map((id) => name[id] ?? "?").join(", ") : "aucun (administrateurs seulement)"}</div>
                  {n.last_error && <div className="mt-1 text-xs text-bad">{n.last_error}</div>}
                </div>
                {admin && <NumberRowActions id={n.id} label={n.label} disabled={n.status === "disabled"} />}
              </div>
              {admin && <NumberForm members={people} countries={CONTACT_COUNTRIES} number={n} />}
            </li>
          ))}
        </ul>
        {admin ? <div className="mt-4"><NumberForm members={people} countries={CONTACT_COUNTRIES} /></div> : <p className="mt-4 text-xs text-muted">Seuls les administrateurs connectent des numéros.</p>}
      </Card>

      {admin && (
        <Card title="Configuration Meta (une fois)" desc="À faire dans votre app Meta (developers.facebook.com › votre app › WhatsApp › Configuration) et dans les variables du serveur.">
          <ol className="list-decimal space-y-3 pl-5 text-sm">
            <li>
              <b>URL de rappel du webhook</b> :{" "}
              <code className="break-all rounded bg-softer px-1.5 py-0.5 text-xs">{appUrl}/api/whatsapp/webhook</code>
              <div className="mt-1 text-xs text-muted">Jeton de vérification : la valeur de WHATSAPP_VERIFY_TOKEN. {ok(env.verify)}</div>
            </li>
            <li>
              <b>Champs du webhook</b> à cocher : <code className="rounded bg-softer px-1 text-xs">messages</code> (messages et statuts d&apos;envoi).
            </li>
            <li>
              <b>Clé secrète de l&apos;app</b> (Paramètres › Général › Clé secrète) dans META_APP_SECRET, pour vérifier que les messages viennent bien de Meta. {ok(env.secret)}
            </li>
            <li>
              <b>Clé de chiffrement</b> des jetons dans WHATSAPP_ENCRYPTION_KEY (<code className="rounded bg-softer px-1 text-xs">openssl rand -hex 32</code>). {ok(env.key)}
            </li>
            <li>
              <b>Jeton permanent</b> : Business Settings › Utilisateurs système › Générer un jeton, avec whatsapp_business_messaging et whatsapp_business_management, puis collez-le dans le numéro ci-dessus.
            </li>
            <li>
              <b>Agent IA</b> : ANTHROPIC_API_KEY (déjà utilisée pour l&apos;analyse des appels). {ok(env.ai)}
            </li>
          </ol>
        </Card>
      )}

      {numbers.map((n) => (
        <Card key={n.id} title={`Agent IA · ${n.label}`} desc="Claude répond aux messages reçus sur ce numéro avec le contexte « IA & analyse », la fiche du prospect et la base de connaissances. Il passe la main à un humain dès qu'il n'est pas sûr, et vous pouvez reprendre la conversation à tout moment.">
          <AgentForm number={n} members={people} disabled={!admin} />
        </Card>
      ))}

      {numbers.length > 0 && (
        <Card title="Base de connaissances de l'agent" desc="Textes que l'agent peut citer : FAQ, offres, conditions, process. Pour chaque message, il reçoit les passages les plus proches de la question. Sans réponse dans ces textes, il passe la main.">
          <ul className="divide-y divide-line">
            {docs.map((d) => (
              <li key={d.id} className="py-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-sm font-semibold">{d.title}</div>
                    <div className="text-xs text-muted">
                      {d.number_id ? (numbers.find((n) => n.id === d.number_id)?.label ?? "Numéro supprimé") : "Tous les numéros"} · {d.content.length.toLocaleString("fr-FR")} caractères
                    </div>
                  </div>
                  {admin && (
                    <span className="flex items-center gap-3">
                      <KnowledgeForm numbers={numbers} doc={d} />
                      <DeleteKnowledge id={d.id} title={d.title} />
                    </span>
                  )}
                </div>
              </li>
            ))}
          </ul>
          {!docs.length && <p className="mb-3 text-sm text-muted">Aucun document. L&apos;agent s&apos;appuie seulement sur le contexte « IA & analyse ».</p>}
          {admin && <div className="mt-3"><KnowledgeForm numbers={numbers} /></div>}
        </Card>
      )}
    </>
  );
}
