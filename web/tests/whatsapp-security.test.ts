import crypto from "node:crypto";
import { afterEach, describe, expect, it } from "vitest";
import { decryptSecret, encryptSecret, hasEncryptionKey } from "../src/lib/whatsapp/crypto";
import { parseSecrets, sameToken, verifyMetaSignature } from "../src/lib/whatsapp/signature";

const sign = (body: string, secret: string) => `sha256=${crypto.createHmac("sha256", secret).update(body).digest("hex")}`;

describe("signature des webhooks Meta", () => {
  const body = JSON.stringify({ entry: [] });
  it("accepte une signature valide, avec un ou plusieurs secrets", () => {
    expect(verifyMetaSignature(body, sign(body, "s1"), ["s1"])).toBe(true);
    expect(verifyMetaSignature(body, sign(body, "s2"), parseSecrets(" s1 , s2 "))).toBe(true);
  });
  it("refuse une signature fausse, absente, ou sans secret configuré", () => {
    expect(verifyMetaSignature(body, sign(body, "autre"), ["s1"])).toBe(false);
    expect(verifyMetaSignature(`${body} `, sign(body, "s1"), ["s1"])).toBe(false);
    expect(verifyMetaSignature(body, null, ["s1"])).toBe(false);
    expect(verifyMetaSignature(body, "md5=abc", ["s1"])).toBe(false);
    expect(verifyMetaSignature(body, sign(body, "s1"), [])).toBe(false);
  });
  it("compare les jetons de vérification", () => {
    expect(sameToken("abc", "abc")).toBe(true);
    expect(sameToken("abc", "abcd")).toBe(false);
  });
});

describe("chiffrement des jetons Meta", () => {
  const prev = process.env.WHATSAPP_ENCRYPTION_KEY;
  afterEach(() => {
    process.env.WHATSAPP_ENCRYPTION_KEY = prev;
  });
  it("chiffre et déchiffre, avec un résultat différent à chaque fois", () => {
    process.env.WHATSAPP_ENCRYPTION_KEY = "a".repeat(64);
    const a = encryptSecret("EAAG-jeton");
    const b = encryptSecret("EAAG-jeton");
    expect(a).not.toBe(b);
    expect(a.split(":")).toHaveLength(3);
    expect(decryptSecret(a)).toBe("EAAG-jeton");
  });
  it("refuse un jeton modifié en base ou une autre clé", () => {
    process.env.WHATSAPP_ENCRYPTION_KEY = "b".repeat(64);
    const enc = encryptSecret("secret");
    const [iv, ct, tag] = enc.split(":");
    const flipped = `${iv}:${(parseInt(ct[0], 16) ^ 1).toString(16)}${ct.slice(1)}:${tag}`;
    expect(() => decryptSecret(flipped)).toThrow();
    process.env.WHATSAPP_ENCRYPTION_KEY = "c".repeat(64);
    expect(() => decryptSecret(enc)).toThrow();
  });
  it("signale une clé absente ou mal formée", () => {
    process.env.WHATSAPP_ENCRYPTION_KEY = "trop-courte";
    expect(hasEncryptionKey()).toBe(false);
    expect(() => encryptSecret("x")).toThrow(/WHATSAPP_ENCRYPTION_KEY/);
  });
});
