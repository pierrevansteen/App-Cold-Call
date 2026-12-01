import { phoneKind } from "../phone";

type C = { id: string; full_name: string; email: string | null; phone: string | null; mobile: string | null };

/**
 * Contact à utiliser pour écrire à l'entreprise (bouton « Rédiger avec l'IA » au niveau de l'entreprise) :
 * celui qui a un mobile (WhatsApp), sinon celui qui a un e-mail, sinon le premier. Aucun contact : null.
 */
export function bestContact(contacts: C[], country: string | null | undefined) {
  const mobileOf = (c: C) => [c.mobile, c.phone].find((n) => phoneKind(n, country) === "mobile") ?? null;
  const c = contacts.find((x) => mobileOf(x)) ?? contacts.find((x) => x.email) ?? contacts[0];
  if (!c) return null;
  return { id: c.id, name: c.full_name, phone: mobileOf(c) ?? c.mobile ?? c.phone, email: c.email ?? contacts.find((x) => x.email)?.email ?? null };
}
