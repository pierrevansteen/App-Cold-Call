/**
 * Type d'un numéro de téléphone (mobile / fixe) selon les plans de numérotation officiels.
 * Pays couverts : France, Belgique, Suisse, Luxembourg, Maroc. Autres pays ou numéros spéciaux (0800, 08…) : « autre ».
 *
 * ⚠️ La même logique existe côté base (fonction SQL public.phone_kind, migrations 0015, 0016 et 0021) pour filtrer
 * les prospects Maps : toute modification ici doit y être reportée (tests/phone.test.ts liste les cas).
 */
export type PhoneKind = "mobile" | "fixe" | "autre";

const CC: Record<string, string> = { fr: "33", be: "32", ch: "41", lu: "352", ma: "212" };
/** Longueur du numéro national sans le 0 (pour reconnaître « 33146454066 », écrit sans le +). */
const NSN: Record<string, number[]> = { fr: [9], be: [8, 9], ch: [9], ma: [9] };

/** Numéro au format international sans « + » (ex. 33612345678), ou null s'il est illisible. */
export function toInternational(raw: string | null | undefined, country?: string | null): string | null {
  if (!raw) return null;
  // « T: +39… », « Tél. 01… » : on ignore l'étiquette devant le numéro
  let s = raw.split(/[;,/]| ou /i)[0].replace(/\(0\)/g, "").trim().replace(/^[^\d+]+/, "");
  const plus = s.startsWith("+");
  s = s.replace(/\D/g, "");
  if (!s) return null;
  if (plus) return s;
  if (s.startsWith("00")) return s.slice(2);
  const cc = CC[(country ?? "").toLowerCase()];
  if (!cc) return null;
  if (cc === "352") return s.startsWith("352") && s.length > 9 ? s : `352${s}`; // pas de 0 national au Luxembourg
  if (s.startsWith("0")) return `${cc}${s.slice(1)}`;
  // Indicatif du pays écrit sans « + » ni « 00 » (33146454066, 33-3-80-90-53-53)
  const c = (country ?? "").toLowerCase();
  return s.startsWith(cc) && NSN[c]?.includes(s.length - cc.length) ? s : null;
}

export function phoneKind(raw: string | null | undefined, country?: string | null): PhoneKind | null {
  const n = toInternational(raw, country);
  if (!n) return null;
  const rule = (cc: string, mobile: RegExp, fixe: RegExp): PhoneKind | undefined => {
    if (!n.startsWith(cc)) return undefined;
    const nsn = n.slice(cc.length);
    return mobile.test(nsn) ? "mobile" : fixe.test(nsn) ? "fixe" : "autre";
  };
  return (
    rule("33", /^[67]\d{8}$/, /^[1-59]\d{8}$/) ?? // France : 06 / 07 mobiles ; 01-05, 09 fixes
    rule("352", /^6[2679][18]\d{6}$/, /^[2-57-9]\d{3,9}$/) ?? // Luxembourg : 621, 628, 661, 668, 671, 678, 691, 698
    rule("212", /^[67]\d{8}$/, /^5\d{8}$/) ?? // Maroc : 06 / 07 mobiles, 05 fixes
    rule("32", /^4[5-9]\d{7}$/, /^[1-9]\d{7}$/) ?? // Belgique : 04XX XX XX XX mobile (9 chiffres), fixes sur 8
    rule("41", /^7[5-9]\d{7}$/, /^(?:[2-6]\d|81|91)\d{7}$/) ?? // Suisse : 075-079 mobiles
    "autre"
  );
}

/**
 * Liens WhatsApp vers une conversation, texte pré-rempli. Le lien court « wa.me » perd souvent le texte quand il
 * passe par l'application WhatsApp de l'ordinateur : on utilise le lien complet, et WhatsApp Web en second choix.
 */
export function whatsappLinks(intl: string, text?: string) {
  const q = new URLSearchParams({ phone: intl, ...(text ? { text } : {}) }).toString().replace(/\+/g, "%20");
  return { app: `https://api.whatsapp.com/send?${q}`, web: `https://web.whatsapp.com/send?${q}` };
}

export const PHONE_KIND_LABEL: Record<PhoneKind, string> = { mobile: "Mobile", fixe: "Fixe", autre: "Autre" };
