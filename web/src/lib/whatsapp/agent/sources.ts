import "server-only";
import { isPublicWebUrl } from "@/lib/prospects/maps/website";
import type { Db } from "../server";
import { htmlToText, internalLinks, sitemapUrls, splitText } from "./extract";

/**
 * Sources de la base de connaissances de l'agent WhatsApp : sites internet (lus page par page) et documents
 * (PDF, Word, texte). Le texte extrait alimente wa_knowledge ; il sert d'information, jamais de consigne.
 */

const UA = "Mozilla/5.0 (compatible; FLUGIA-Appels/1.0; base de connaissances)";
export const MAX_PAGES = 40;
const MAX_HTML = 1_500_000;
const MIN_PAGE_CHARS = 150;

async function fetchText(url: string, accept: string, timeoutMs = 9000): Promise<{ body: string; url: string; type: string } | null> {
  const ctrl = new AbortController();
  const t = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    let current = url;
    for (let hop = 0; hop < 5; hop++) {
      if (!isPublicWebUrl(current)) return null;
      const res = await fetch(current, { headers: { "User-Agent": UA, Accept: accept }, redirect: "manual", signal: ctrl.signal, cache: "no-store" });
      if (res.status >= 300 && res.status < 400) {
        const loc = res.headers.get("location");
        if (!loc) return null;
        current = new URL(loc, current).toString();
        continue;
      }
      if (!res.ok) return null;
      return { body: (await res.text()).slice(0, MAX_HTML), url: current, type: res.headers.get("content-type") ?? "" };
    }
    return null;
  } catch {
    return null;
  } finally {
    clearTimeout(t);
  }
}

/** Adresse saisie → adresse de départ propre (https par défaut). */
export function normalizeSiteUrl(raw: string): string | null {
  const s = raw.trim();
  if (!s) return null;
  try {
    const u = new URL(/^https?:\/\//i.test(s) ? s : `https://${s}`);
    u.hash = "";
    return isPublicWebUrl(u.toString()) ? u.toString() : null;
  } catch {
    return null;
  }
}

export type Page = { url: string; title: string; text: string };

/** Lit le site : sitemap.xml s'il existe, sinon les liens internes à partir de la page d'accueil (2 niveaux). */
export async function crawlSite(start: string, deadline: number, maxPages = MAX_PAGES): Promise<Page[]> {
  const origin = new URL(start).origin;
  const queue: string[] = [start.replace(/\/$/, "")];
  const sm = await fetchText(`${origin}/sitemap.xml`, "application/xml,text/xml");
  if (sm && /<(urlset|sitemapindex)/i.test(sm.body)) {
    const first = sitemapUrls(sm.body, start);
    const sitemaps = first.sitemaps;
    let pages = first.pages;
    for (const child of sitemaps.slice(0, 5)) {
      if (pages.length >= maxPages * 2 || Date.now() > deadline) break;
      const c = await fetchText(child, "application/xml,text/xml");
      if (c) pages = pages.concat(sitemapUrls(c.body, start).pages);
    }
    // Pages les plus courtes d'abord (accueil, offres, tarifs…), articles de blog à la fin
    pages.sort((a, b) => a.split("/").length - b.split("/").length || a.length - b.length);
    queue.push(...pages);
  }
  const seen = new Set<string>();
  const out: Page[] = [];
  const texts = new Set<string>();
  const depth = new Map<string, number>([[queue[0], 0]]);
  while (queue.length && out.length < maxPages && Date.now() < deadline) {
    const url = queue.shift()!;
    if (seen.has(url)) continue;
    seen.add(url);
    const r = await fetchText(url, "text/html");
    if (!r || !r.type.includes("text/html")) continue;
    const { title, text } = htmlToText(r.body);
    if (text.length >= MIN_PAGE_CHARS && !texts.has(text)) {
      texts.add(text);
      out.push({ url: r.url, title: title || new URL(r.url).pathname, text });
    }
    const d = depth.get(url) ?? 0;
    if (d < 2) {
      for (const link of internalLinks(r.body, r.url)) {
        if (!seen.has(link) && !depth.has(link)) {
          depth.set(link, d + 1);
          queue.push(link);
        }
      }
    }
  }
  return out;
}

/** Relit un site et remplace ses textes dans la base de connaissances. */
export async function syncSiteSource(db: Db, sourceId: string, deadline = Date.now() + 240_000): Promise<{ pages: number; error?: string }> {
  const { data: src } = await db.from("wa_knowledge_sources").select("id,workspace_id,number_id,url,created_by").eq("id", sourceId).maybeSingle();
  if (!src?.url) return { pages: 0, error: "Source introuvable." };
  const pages = await crawlSite(src.url, deadline).catch(() => [] as Page[]);
  const now = new Date().toISOString();
  if (!pages.length) {
    const error = "Aucune page lisible : le site bloque peut-être les robots, ou son contenu est chargé uniquement en JavaScript. Ajoutez plutôt un document.";
    await db.from("wa_knowledge_sources").update({ status: "error", last_error: error, last_synced_at: now }).eq("id", src.id);
    return { pages: 0, error };
  }
  const rows = pages.flatMap((p) =>
    splitText(p.text).map((part, i, all) => ({
      workspace_id: src.workspace_id,
      number_id: src.number_id,
      source_id: src.id,
      url: p.url,
      title: `${p.title.slice(0, 100)}${all.length > 1 ? ` (partie ${i + 1})` : ""}`,
      content: part,
      updated_by: src.created_by,
      updated_at: now,
    })),
  );
  await db.from("wa_knowledge").delete().eq("source_id", src.id);
  for (let i = 0; i < rows.length; i += 50) {
    const { error } = await db.from("wa_knowledge").insert(rows.slice(i, i + 50));
    if (error) {
      await db.from("wa_knowledge_sources").update({ status: "error", last_error: error.message, last_synced_at: now }).eq("id", src.id);
      return { pages: 0, error: error.message };
    }
  }
  await db
    .from("wa_knowledge_sources")
    .update({ status: "ready", pages: pages.length, chars: pages.reduce((a, p) => a + p.text.length, 0), last_error: null, last_synced_at: now })
    .eq("id", src.id);
  return { pages: pages.length };
}

export const FILE_TYPES = ".pdf,.docx,.txt,.md,.csv,.html,.htm";
export const MAX_FILE_BYTES = 4 * 1024 * 1024;

/** Texte d'un document : PDF (unpdf), Word .docx (mammoth), texte brut, Markdown, CSV ou HTML. */
export async function extractFileText(name: string, bytes: ArrayBuffer): Promise<string> {
  const ext = name.toLowerCase().split(".").pop() ?? "";
  if (ext === "pdf") {
    const { extractText, getDocumentProxy } = await import("unpdf");
    const pdf = await getDocumentProxy(new Uint8Array(bytes));
    const { text } = await extractText(pdf, { mergePages: true });
    return String(text).replace(/[ \t]+\n/g, "\n").replace(/\n{3,}/g, "\n\n").trim();
  }
  if (ext === "docx") {
    const mammoth = await import("mammoth");
    const { value } = await mammoth.extractRawText({ buffer: Buffer.from(bytes) });
    return value.replace(/\n{3,}/g, "\n\n").trim();
  }
  const raw = new TextDecoder("utf-8").decode(bytes);
  if (ext === "html" || ext === "htm") return htmlToText(raw).text;
  if (["txt", "md", "csv"].includes(ext)) return raw.replace(/\r\n/g, "\n").trim();
  throw new Error(`Format non pris en charge (${ext || "inconnu"}) : PDF, Word (.docx), texte, Markdown, CSV ou HTML.`);
}
