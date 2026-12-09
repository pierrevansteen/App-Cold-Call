import Link from "next/link";
import { phoneKind, toInternational, whatsappLinks, PHONE_KIND_LABEL } from "@/lib/phone";

/**
 * Boutons de contact d'un prospect :
 * - téléphone mobile : « Appeler » et « Message » WhatsApp (ouvrent la conversation dans WhatsApp, depuis le compte
 *   de l'utilisateur ouvert sur son appareil ; WhatsApp ne permet pas de lancer l'appel lui-même par un lien) ;
 * - téléphone fixe (ou pas de mobile) : bouton e-mail, plein s'il y a une adresse, grisé sinon.
 * Sans hook : utilisable dans les composants serveur et client.
 */
export function ContactActions({
  phone,
  email,
  country,
  whatsapp,
  inbox,
  compact = false,
}: {
  phone: string | null | undefined;
  email: string | null | undefined;
  country: string | null | undefined;
  /** Numéro WhatsApp connecté par l'utilisateur ; null = pas encore connecté. */
  whatsapp: string | null;
  /** WhatsApp Business connecté : « Message » ouvre la conversation dans la boîte de réception de l'app. */
  inbox?: { source: "recrutement" | "maps"; id: string; contactId?: string | null } | null;
  compact?: boolean;
}) {
  const kind = phoneKind(phone, country);
  const intl = toInternational(phone, country);
  const pill = `inline-flex items-center gap-1 rounded-full border font-semibold whitespace-nowrap ${compact ? "px-2 py-0.5 text-[11px]" : "px-2.5 py-1 text-xs"}`;

  if (kind === "mobile" && intl && inbox) {
    const q = new URLSearchParams({ source: inbox.source, id: inbox.id, tel: `+${intl}`, ...(inbox.contactId ? { contact: inbox.contactId } : {}) });
    return (
      <span className="inline-flex flex-wrap gap-1.5">
        {whatsapp && (
          <a href={whatsappLinks(intl).app} target="_blank" rel="noopener noreferrer" draggable={false} className={`${pill} border-[#1faa59] bg-white text-[#178a48] hover:bg-[#e9f8ef]`} title={`Ouvre la conversation depuis votre WhatsApp (${whatsapp}) : cliquez ensuite sur l'icône d'appel de WhatsApp`}>
            <WaIcon /> Appeler
          </a>
        )}
        <Link href={`/whatsapp/ouvrir?${q}`} draggable={false} className={`${pill} border-[#1faa59] bg-[#1faa59] text-white hover:bg-[#178a48]`} title="Écrire depuis WhatsApp Business : la conversation reste dans l'app, rattachée au prospect">
          <WaIcon /> Message
        </Link>
      </span>
    );
  }

  if (kind === "mobile" && intl) {
    if (!whatsapp)
      return (
        <Link href="/reglages/integrations" draggable={false} className={`${pill} border-dashed border-line text-muted hover:text-cta`} title="Connectez votre numéro WhatsApp pour appeler ou écrire à ce prospect">
          <WaIcon /> Connecter WhatsApp
        </Link>
      );
    const from = `depuis votre WhatsApp (${whatsapp})`;
    return (
      <span className="inline-flex flex-wrap gap-1.5">
        <a href={whatsappLinks(intl).app} target="_blank" rel="noopener noreferrer" draggable={false} className={`${pill} border-[#1faa59] bg-[#1faa59] text-white hover:bg-[#178a48]`} title={`Ouvre la conversation ${from} : cliquez ensuite sur l'icône d'appel de WhatsApp`}>
          <WaIcon /> Appeler
        </a>
        <a href={whatsappLinks(intl, "Bonjour,\n\n").app} target="_blank" rel="noopener noreferrer" draggable={false} className={`${pill} border-[#1faa59] bg-white text-[#178a48] hover:bg-[#e9f8ef]`} title={`Écrire un message ${from}`}>
          <WaIcon /> Message
        </a>
      </span>
    );
  }

  return email ? (
    <a href={`mailto:${email}`} draggable={false} className={`${pill} border-cta bg-cta text-white hover:bg-deep`} title={`Écrire à ${email}`}>
      <MailIcon /> E-mail
    </a>
  ) : (
    <span className={`${pill} cursor-not-allowed border-dashed border-line bg-softer text-muted`} title="Aucune adresse e-mail connue pour ce prospect" aria-disabled="true">
      <MailIcon /> Pas d&apos;e-mail
    </span>
  );
}

/** Étiquette « Mobile » / « Fixe » à côté d'un numéro. */
export function PhoneKindChip({ phone, country }: { phone: string | null | undefined; country: string | null | undefined }) {
  const kind = phoneKind(phone, country);
  if (!kind || kind === "autre") return null;
  return <span className={`ml-1 rounded px-1 py-px text-[10px] font-semibold uppercase tracking-wide ${kind === "mobile" ? "bg-good-bg text-good" : "bg-soft text-ink-2"}`}>{PHONE_KIND_LABEL[kind]}</span>;
}

const WaIcon = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="currentColor" aria-hidden>
    <path d="M12 2a10 10 0 0 0-8.6 15.1L2 22l5-1.3A10 10 0 1 0 12 2Zm0 18.2a8.2 8.2 0 0 1-4.2-1.2l-.3-.2-3 .8.8-2.9-.2-.3A8.2 8.2 0 1 1 12 20.2Zm4.5-6.1c-.2-.1-1.5-.7-1.7-.8-.2-.1-.4-.1-.6.1l-.8 1c-.1.2-.3.2-.5.1a6.7 6.7 0 0 1-3.3-2.9c-.2-.4.2-.4.7-1.3.1-.2 0-.3 0-.4l-.8-1.8c-.2-.5-.4-.4-.6-.4h-.5a1 1 0 0 0-.7.3 3 3 0 0 0-.9 2.2 5.2 5.2 0 0 0 1.1 2.8 11.9 11.9 0 0 0 4.6 4c1.7.7 2.4.8 3.2.7a2.8 2.8 0 0 0 1.8-1.3 2.3 2.3 0 0 0 .2-1.3c-.1-.1-.2-.2-.5-.3Z" />
  </svg>
);
const MailIcon = () => (
  <svg viewBox="0 0 24 24" className="h-3.5 w-3.5" fill="none" stroke="currentColor" strokeWidth={2} strokeLinecap="round" strokeLinejoin="round" aria-hidden>
    <rect x="3" y="5" width="18" height="14" rx="2" />
    <path d="m3 7 9 6 9-6" />
  </svg>
);
