/**
 * Texte lisible à partir d'une page web (sans dépendance serveur : testé dans tests/whatsapp-sources.test.ts).
 */

const ENTITIES: Record<string, string> = { amp: "&", lt: "<", gt: ">", quot: '"', apos: "'", nbsp: " ", eacute: "é", egrave: "è", ecirc: "ê", agrave: "à", acirc: "â", ccedil: "ç", ocirc: "ô", ucirc: "û", ugrave: "ù", icirc: "î", iuml: "ï", euml: "ë", rsquo: "’", lsquo: "‘", rdquo: "”", ldquo: "“", hellip: "…", ndash: "–", mdash: "—", euro: "€", laquo: "«", raquo: "»" };

export function decodeEntities(s: string): string {
  return s.replace(/&(#x[0-9a-f]+|#\d+|[a-z]+);/gi, (m, e: string) => {
    if (e[0] === "#") {
      const code = e[1].toLowerCase() === "x" ? parseInt(e.slice(2), 16) : parseInt(e.slice(1), 10);
      return Number.isFinite(code) && code > 0 && code < 0x110000 ? String.fromCodePoint(code) : m;
    }
    return ENTITIES[e.toLowerCase()] ?? m;
  });
}

/** Titre et texte principal d'une page HTML : sans scripts, styles, menus, pieds de page ni formulaires. */
export function htmlToText(html: string): { title: string; text: string } {
  const title = decodeEntities((html.match(/<title[^>]*>([\s\S]*?)<\/title>/i)?.[1] ?? "").replace(/\s+/g, " ").trim());
  let body = html.match(/<body[^>]*>([\s\S]*)<\/body>/i)?.[1] ?? html;
  body = body
    .replace(/<!--[\s\S]*?-->/g, " ")
    .replace(/<(script|style|noscript|svg|nav|footer|form|iframe|template|button|select)\b[\s\S]*?<\/\1>/gi, " ")
    .replace(/<(br|hr)\s*\/?>/gi, "\n")
    .replace(/<\/(p|div|section|article|li|tr|h[1-6]|blockquote|header|main|ul|ol|table|dd|dt)>/gi, "\n")
    .replace(/<li[^>]*>/gi, "\n• ")
    .replace(/<[^>]+>/g, " ");
  const text = decodeEntities(body)
    .split("\n")
    .map((l) => l.replace(/[ \t ]+/g, " ").trim())
    .filter((l) => l.length > 1)
    .filter((l, i, arr) => arr.indexOf(l) === i) // lignes répétées (menus, bandeaux cookies)
    .join("\n")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
  return { title, text };
}

const SKIP_EXT = /\.(jpe?g|png|gif|webp|svg|ico|pdf|zip|rar|mp4|mp3|webm|mov|avi|css|js|json|xml|docx?|xlsx?|pptx?|woff2?|ttf|eot)$/i;
const SKIP_PATH = /\/(wp-admin|wp-login|wp-json|cart|panier|checkout|compte|account|login|connexion|feed|tag|author|search|recherche)(\/|$)/i;

/** Liens internes d'une page (même domaine, sans ancre, sans fichiers ni pages techniques). */
export function internalLinks(html: string, pageUrl: string): string[] {
  const base = new URL(pageUrl);
  const host = base.hostname.replace(/^www\./, "");
  const out = new Set<string>();
  for (const m of html.matchAll(/<a\b[^>]*href\s*=\s*["']([^"']+)["']/gi)) {
    if (m[1].startsWith("#")) continue;
    try {
      const u = new URL(decodeEntities(m[1]), base);
      if (u.protocol !== "https:" && u.protocol !== "http:") continue;
      if (u.hostname.replace(/^www\./, "") !== host) continue;
      if (SKIP_EXT.test(u.pathname) || SKIP_PATH.test(u.pathname)) continue;
      u.hash = "";
      for (const k of [...u.searchParams.keys()]) if (/^(utm_|fbclid|gclid|ref$|lang$)/i.test(k)) u.searchParams.delete(k);
      out.add(u.toString().replace(/\/$/, ""));
    } catch {
      /* lien illisible */
    }
  }
  return [...out];
}

/** Adresses d'un sitemap.xml (même domaine). */
export function sitemapUrls(xml: string, siteUrl: string): { pages: string[]; sitemaps: string[] } {
  const host = new URL(siteUrl).hostname.replace(/^www\./, "");
  const locs = [...xml.matchAll(/<loc>\s*([^<\s]+)\s*<\/loc>/gi)].map((m) => decodeEntities(m[1]));
  const same = locs.filter((l) => {
    try {
      return new URL(l).hostname.replace(/^www\./, "") === host;
    } catch {
      return false;
    }
  });
  const isIndex = /<sitemapindex/i.test(xml);
  return isIndex ? { pages: [], sitemaps: same } : { pages: same.filter((u) => !SKIP_EXT.test(new URL(u).pathname)).map((u) => u.replace(/\/$/, "")), sitemaps: [] };
}

/** Découpe un long texte en parties (une base de connaissances limite chaque texte à 30 000 caractères). */
export function splitText(text: string, max = 29_000): string[] {
  const parts: string[] = [];
  let rest = text.trim();
  while (rest.length > max) {
    const cut = Math.max(rest.lastIndexOf("\n\n", max), rest.lastIndexOf("\n", max), rest.lastIndexOf(". ", max));
    const at = cut > max * 0.5 ? cut + 1 : max;
    parts.push(rest.slice(0, at).trim());
    rest = rest.slice(at).trim();
  }
  if (rest) parts.push(rest);
  return parts;
}
