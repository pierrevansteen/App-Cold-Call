import Link from "next/link";
import { listMembers } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { listNumbersWithMembers } from "@/lib/whatsapp/data";
import { CONTACT_COUNTRIES } from "@/lib/prospects/maps/origins";
import { AgentForm, NumberForm, NumberRowActions, SubscriptionStatus } from "./SettingsClient";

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

/** Réglages › WhatsApp : numéros WhatsApp Business, agent IA par numéro, base de connaissances. */
export async function WhatsappSettings({ wsId, admin }: { wsId: string; admin: boolean }) {
  if (isDemo) return <Card title="WhatsApp Business"><p className="text-sm text-muted">Indisponible en mode démo : WhatsApp Business a besoin de la base de données.</p></Card>;
  const [numbers, members] = await Promise.all([listNumbersWithMembers(wsId), listMembers(wsId)]);
  const people = members.map((m) => ({ id: m.user_id, name: m.full_name || m.email }));
  const name = Object.fromEntries(people.map((p) => [p.id, p.name]));
  // Variables du serveur indispensables (vérifiées sans rien afficher quand tout est en place)
  const missing = [
    !process.env.WHATSAPP_VERIFY_TOKEN && "WHATSAPP_VERIFY_TOKEN",
    !process.env.META_APP_SECRET && "META_APP_SECRET",
    !/^[0-9a-fA-F]{64}$/.test(process.env.WHATSAPP_ENCRYPTION_KEY ?? "") && "WHATSAPP_ENCRYPTION_KEY",
    !process.env.ANTHROPIC_API_KEY && "ANTHROPIC_API_KEY",
  ].filter(Boolean) as string[];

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
              {n.status !== "disabled" && <SubscriptionStatus id={n.id} subscribedAt={n.subscribed_at} error={n.subscription_error} admin={admin} />}
              {admin && <NumberForm members={people} countries={CONTACT_COUNTRIES} number={n} />}
            </li>
          ))}
        </ul>
        {admin ? <div className="mt-4"><NumberForm members={people} countries={CONTACT_COUNTRIES} /></div> : <p className="mt-4 text-xs text-muted">Seuls les administrateurs connectent des numéros.</p>}
      </Card>

      {/* Configuration Meta : plus d'explication à l'écran ; une alerte seulement si une variable du serveur manque */}
      {admin && missing.length > 0 && (
        <p className="rounded-xl bg-warn-bg p-3 text-sm text-warn">
          WhatsApp Business : configuration du serveur incomplète ({missing.join(", ")}). Les messages risquent de ne pas être reçus ou envoyés.
        </p>
      )}

      {numbers.map((n) => (
        <Card key={n.id} title={`Agent IA · ${n.label}`} desc="Claude répond aux messages reçus sur ce numéro avec le contexte « IA & analyse », la fiche du prospect et la base de connaissances. Il passe la main à un humain dès qu'il n'est pas sûr, et vous pouvez reprendre la conversation à tout moment.">
          <AgentForm number={n} members={people} disabled={!admin} />
        </Card>
      ))}

      {numbers.length > 0 && (
        <Card title="Base de connaissances de l'agent" desc="Site internet, documents et textes que l'agent peut utiliser pour répondre.">
          <Link href="/whatsapp/connaissances" className="btn btn-ghost">Gérer la base de connaissances (WhatsApp › Base de connaissances)</Link>
        </Card>
      )}
    </>
  );
}
