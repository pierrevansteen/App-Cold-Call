import Link from "next/link";

const TABS = [
  { key: "conversations", label: "Conversations", href: "/whatsapp" },
  { key: "campagnes", label: "Campagnes", href: "/whatsapp/campagnes" },
  { key: "modeles", label: "Modèles", href: "/whatsapp/modeles" },
  { key: "automatisations", label: "Automatisations", href: "/whatsapp/automatisations" },
  { key: "connaissances", label: "Base de connaissances", href: "/whatsapp/connaissances" },
] as const;

/** Onglets de la section WhatsApp (même présentation que les sections d'Analytics). */
export function WaTabs({ current }: { current: (typeof TABS)[number]["key"] }) {
  return (
    <nav className="mb-5 flex gap-6 overflow-x-auto border-b border-line" aria-label="Sections WhatsApp">
      {TABS.map((t) => (
        <Link key={t.key} href={t.href} aria-current={current === t.key ? "page" : undefined} className={`-mb-px whitespace-nowrap border-b-2 pb-2.5 text-sm font-semibold ${current === t.key ? "border-cta text-cta" : "border-transparent text-muted hover:text-ink"}`}>
          {t.label}
        </Link>
      ))}
    </nav>
  );
}

/** Rien à afficher tant qu'aucun numéro WhatsApp Business n'est connecté. */
export function WaEmpty({ admin }: { admin: boolean }) {
  return (
    <section className="card p-8 text-center">
      <h2 className="text-lg font-bold">Aucun numéro WhatsApp Business</h2>
      <p className="mx-auto mt-2 max-w-xl text-sm text-muted">
        Connectez un ou plusieurs numéros WhatsApp Business (API Cloud de Meta) : les messages des prospects arrivent ici, rattachés à leur fiche, et l&apos;agent IA peut leur répondre à votre place.
      </p>
      {admin ? (
        <Link href="/reglages/whatsapp" className="btn btn-primary mt-5">Connecter un numéro dans Réglages</Link>
      ) : (
        <p className="mt-4 text-sm text-muted">Demandez à un administrateur de vous attribuer un numéro (Réglages › WhatsApp).</p>
      )}
    </section>
  );
}

export const WaIcon = ({ className = "h-3.5 w-3.5" }: { className?: string }) => (
  <svg viewBox="0 0 24 24" className={className} fill="currentColor" aria-hidden>
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.2-.2-.5-.3Z" />
  </svg>
);
