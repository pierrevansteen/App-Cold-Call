import crypto from "node:crypto";

/**
 * Chiffrement des jetons d'accès Meta (AES-256-GCM, authentifié : un jeton modifié en base ne se déchiffre pas).
 * Clé : WHATSAPP_ENCRYPTION_KEY, 64 caractères hexadécimaux (32 octets) — `openssl rand -hex 32`.
 * Format stocké : « iv:chiffré:tag » en hexadécimal. Adapté de wacrm (licence MIT).
 */
const IV_LENGTH = 12;
const TAG_LENGTH = 16;

function key(): Buffer {
  const raw = process.env.WHATSAPP_ENCRYPTION_KEY ?? "";
  if (!/^[0-9a-fA-F]{64}$/.test(raw)) {
    throw new Error("WHATSAPP_ENCRYPTION_KEY manquante ou invalide (64 caractères hexadécimaux, voir .env.example).");
  }
  return Buffer.from(raw, "hex");
}

export const hasEncryptionKey = () => /^[0-9a-fA-F]{64}$/.test(process.env.WHATSAPP_ENCRYPTION_KEY ?? "");

export function encryptSecret(text: string): string {
  const iv = crypto.randomBytes(IV_LENGTH);
  const cipher = crypto.createCipheriv("aes-256-gcm", key(), iv);
  const enc = Buffer.concat([cipher.update(text, "utf8"), cipher.final()]);
  return `${iv.toString("hex")}:${enc.toString("hex")}:${cipher.getAuthTag().toString("hex")}`;
}

export function decryptSecret(stored: string): string {
  const [ivHex, ctHex, tagHex] = stored.split(":");
  if (!ivHex || ctHex === undefined || !tagHex) throw new Error("Jeton chiffré illisible.");
  const iv = Buffer.from(ivHex, "hex");
  const tag = Buffer.from(tagHex, "hex");
  if (iv.length !== IV_LENGTH || tag.length !== TAG_LENGTH) throw new Error("Jeton chiffré illisible.");
  const decipher = crypto.createDecipheriv("aes-256-gcm", key(), iv);
  decipher.setAuthTag(tag);
  return Buffer.concat([decipher.update(Buffer.from(ctHex, "hex")), decipher.final()]).toString("utf8");
}
