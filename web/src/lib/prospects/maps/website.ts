import "server-only";
// Secours n°1 : lire le site web de l'établissement pour trouver téléphone et e-mail.
// Gratuit. On ne lit que la page d'accueil et une page de contact, avec un délai court.
// Seules des coordonnées professionnelles publiées par l'établissement lui-même sont gardées.

const UA = "Mozilla/5.0 (compatible; FLUGIA-Appels/1.0)";
const CONTACT_PATHS = ["/contact", "/contact/", "/nous-contacter", "/contactez-nous", "/fr/contact", "/contact-us", "/kontakt"];
const MAX_BYTES = 600_000;

export interface WebsiteContact {
  phone: string | null;
  email: string | null;
}

/**
 * Les adresses viennent de données publiques (OpenStreetMap, Google) : on refuse tout ce qui n'est pas
 * un site web public (adresses IP, localhost, réseaux internes, ports exotiques), y compris après redirection.
 */
export function isPublicWebUrl(raw: string): boolean {
  let u: URL;
  try {
    u = new URL(raw);
  } catch {
    return false;
  }
  if (u.protocol !== "https:" && u.protocol !== "http:") return false;
  if (u.username || u.password) return false;
  if (u.port && u.port !== "80" && u.port !== "443") return false;
  const h = u.hostname.toLowerCase().replace(/\.$/, "");
  if (!h.includes(".")) return false; // localhost, noms internes
  if (/^[\d.]+$/.test(h) || h.includes(":") || h.startsWith("[")) return false; // IPv4 / IPv6 littérales
  if (/\.(local|localhost|internal|lan|home|corp|intranet|test|invalid|example)$/.test(h)) return false;
  return true;
}

async function getHtml(url: string, timeoutMs = 7000): Promise<string | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let current = url;
    for (let hop = 0; hop < 4; hop++) {
      if (!isPublicWebUrl(current)) return null;
      const res = await fetch(current, {
        headers: { "User-Agent": UA, Accept: "text/html" },
        redirect: "manual",
        signal: ctrl.signal,
      });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return null;
        current = new URL(loc, current).toString();
        continue;
      }
      if (!res.ok || !(res.headers.get("content-type") ?? "").includes("text/html")) return null;
      const text = await res.text();
      return text.slice(0, MAX_BYTES);
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

const EMAIL_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,24}/g;
const BAD_EMAIL = /(\.(png|jpe?g|gif|svg|webp|css|js)$)|example\.|sentry|wixpress|domain\.com|email\.com|@2x|u003e/i;

function decodeCfEmail(hex: string) {
  // Adresses masquées par Cloudflare (data-cfemail)
  const key = parseInt(hex.slice(0, 2), 16);
  let out = "";
  for (let i = 2; i < hex.length; i += 2) out += String.fromCharCode(parseInt(hex.slice(i, i + 2), 16) ^ key);
  return out;
}

/** decodeURIComponent qui ne plante pas sur un « % » mal formé (fréquent dans les liens mailto: / tel:). */
function safeDecode(s: string) {
  try {
    return decodeURIComponent(s);
  } catch {
    return s;
  }
}

function extract(html: string, siteHost: string): WebsiteContact {
  const emails = new Set<string>();
  for (const m of html.matchAll(/mailto:([^"'?>\s]+)/gi)) emails.add(safeDecode(m[1]).toLowerCase());
  for (const m of html.matchAll(/data-cfemail="([0-9a-f]+)"/gi)) emails.add(decodeCfEmail(m[1]).toLowerCase());
  const text = html.replace(/<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>/gi, " ");
  for (const m of text.matchAll(EMAIL_RE)) emails.add(m[0].toLowerCase());

  const valid = [...emails].filter((e) => !BAD_EMAIL.test(e));
  const root = siteHost.replace(/^www\./, "").split(".").slice(-2).join(".");
  // Priorité : adresse du même domaine, puis adresses génériques (info@, contact@…)
  valid.sort((a, b) => score(b, root) - score(a, root));

  const phones: string[] = [];
  for (const m of html.matchAll(/href=["']tel:([^"']+)["']/gi)) phones.push(safeDecode(m[1]));
  if (!phones.length) {
    // Formats BE/FR/CH/LU/MA : +32 4 123 45 67, 04/123.45.67, 01 23 45 67 89, +41 22 123 45 67…
    const re = /(?:\+|00)(?:32|33|41|352|212)[\s./-]?\(?0?\)?[\s./-]?\d{1,3}(?:[\s./-]?\d{2,3}){2,4}|\b0\d{1,3}[\s./-]?\d{2,3}(?:[\s./-]?\d{2}){2,3}\b/g;
    for (const m of text.replace(/<[^>]+>/g, " ").matchAll(re)) phones.push(m[0]);
  }
  const phone = phones.map((p) => p.trim()).find((p) => p.replace(/\D/g, "").length >= 9) ?? null;

  return { phone, email: valid[0] ?? null };
}

/** Une page illisible ne doit jamais faire échouer l'enrichissement de l'établissement. */
export function safeExtract(html: string, siteHost: string): WebsiteContact {
  try {
    return extract(html, siteHost);
  } catch {
    return { phone: null, email: null };
  }
}

function score(email: string, root: string) {
  let s = 0;
  if (email.endsWith("@" + root) || email.endsWith("." + root)) s += 10;
  if (/^(info|contact|hello|bonjour|accueil|reservation|booking|office|secretariat)@/.test(email)) s += 3;
  if (/^(noreply|no-reply|webmaster|privacy|rgpd|gdpr|dpo)@/.test(email)) s -= 20;
  return s;
}

/**
 * Cherche téléphone et e-mail sur le site (accueil puis page contact).
 * `fallback` (Crawl Brulee) ne sert que si le site bloque la lecture directe : accueil et une page de contact au plus.
 */
export async function findContactOnWebsite(website: string, fallback?: (url: string) => Promise<string | null>): Promise<WebsiteContact> {
  let base: URL;
  try {
    base = new URL(website.startsWith("http") ? website : `https://${website}`);
  } catch {
    return { phone: null, email: null };
  }
  const result: WebsiteContact = { phone: null, email: null };

  let viaFallback = false;
  let home = await getHtml(base.toString());
  if (!home && fallback && isPublicWebUrl(base.toString())) {
    home = await fallback(base.toString()).catch(() => null);
    viaFallback = !!home;
  }
  if (home) Object.assign(result, pickMissing(result, safeExtract(home, base.hostname)));
  if (result.phone && result.email) return result;

  // Lien « contact » trouvé sur l'accueil, sinon chemins habituels
  const linked = home?.match(/href=["']([^"']*(?:contact|kontakt)[^"']*)["']/i)?.[1];
  const candidates = linked ? [linked, ...CONTACT_PATHS] : CONTACT_PATHS;
  for (const path of candidates.slice(0, 3)) {
    let url: string;
    try {
      url = new URL(path, base).toString();
    } catch {
      continue;
    }
    if (new URL(url).hostname !== base.hostname) continue;
    const html = viaFallback ? await fallback!(url).catch(() => null) : await getHtml(url);
    if (!html) continue;
    Object.assign(result, pickMissing(result, safeExtract(html, base.hostname)));
    if (result.phone && result.email) break;
    if (viaFallback) break; // une seule page de contact payante
  }
  return result;
}

function pickMissing(cur: WebsiteContact, found: WebsiteContact): WebsiteContact {
  return { phone: cur.phone ?? found.phone, email: cur.email ?? found.email };
}
