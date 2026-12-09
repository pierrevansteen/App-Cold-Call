import crypto from "node:crypto";

/**
 * Vérification des webhooks Meta. Adapté de wacrm (licence MIT).
 * - POST : Meta signe le corps brut avec le « App Secret » de l'app (en-tête x-hub-signature-256: sha256=<hex>).
 *   META_APP_SECRET peut contenir plusieurs secrets séparés par des virgules (numéros rattachés à plusieurs apps Meta).
 *   Sans secret configuré, tout est refusé : un webhook non signé pourrait être falsifié par n'importe qui.
 * - GET : Meta vérifie l'URL avec le jeton WHATSAPP_VERIFY_TOKEN choisi lors de la configuration du webhook.
 */
export function parseSecrets(raw: string | undefined): string[] {
  return String(raw ?? "")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
}

function matches(rawBody: string, header: string, secret: string): boolean {
  const expected = Buffer.from(`sha256=${crypto.createHmac("sha256", secret).update(rawBody).digest("hex")}`);
  const got = Buffer.from(header);
  return got.length === expected.length && crypto.timingSafeEqual(got, expected);
}

export function verifyMetaSignature(rawBody: string, header: string | null, secrets = parseSecrets(process.env.META_APP_SECRET)): boolean {
  if (!secrets.length || !header || !header.startsWith("sha256=")) return false;
  let ok = false;
  for (const s of secrets) if (matches(rawBody, header, s)) ok = true; // chaque secret est comparé, en temps constant
  return ok;
}

/** Comparaison en temps constant de deux jetons (longueurs quelconques). */
export function sameToken(a: string, b: string): boolean {
  const ha = crypto.createHash("sha256").update(a).digest();
  const hb = crypto.createHash("sha256").update(b).digest();
  return crypto.timingSafeEqual(ha, hb);
}
