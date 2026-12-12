import "server-only";
import { supabaseAdmin } from "../../supabase/server";
import { DEFAULT_AI_SETTINGS, type AiSettings } from "../../types";
import { findContactOnWebsite } from "../maps/website";
import { awaitRun, commentsInput, searchInput, startActor, COMMENTS_ACTOR, SEARCH_ACTOR } from "./apify";
import { draftLeadMessage, triageComments } from "./ai";
import { isGenericEmail, parseCommentItems, parseSearchItems, pickLinkedin, pickWebsite, searchQueries } from "./parse";

/**
 * Traitement d'un import, étape par étape et reprenable : chaque étape enregistre son avancement, et une exécution
 * Apify en cours est reprise avec son identifiant (jamais relancée, donc jamais payée deux fois).
 *   extraction → tri → enrichissement → redaction → termine
 */

export const MAX_COMMENTS = 500;
type Db = ReturnType<typeof supabaseAdmin>;

export interface FbImport {
  id: string;
  workspace_id: string;
  post_url: string;
  topic: string | null;
  share_link: string | null;
  country: string;
  sender_name: string | null;
  status: "extraction" | "tri" | "enrichissement" | "redaction" | "termine" | "erreur";
  comments_run_id: string | null;
  search_run_id: string | null;
}

const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));

export async function apifyToken(db: Db, workspaceId: string): Promise<string | null> {
  const { data } = await db.from("integrations").select("access_token").eq("workspace_id", workspaceId).eq("provider", "apify").maybeSingle();
  return (data?.access_token as string | undefined) ?? null;
}

async function update(db: Db, id: string, fields: Record<string, unknown>) {
  await db.from("fb_imports").update({ ...fields, updated_at: new Date().toISOString() }).eq("id", id);
}

/** Exécute des tâches avec au plus `n` en parallèle, en s'arrêtant à `deadline`. */
async function pool<T>(items: T[], n: number, deadline: number, fn: (t: T) => Promise<void>) {
  let i = 0;
  await Promise.all(
    Array.from({ length: Math.min(n, items.length) }, async () => {
      while (i < items.length && Date.now() < deadline) await fn(items[i++]);
    }),
  );
}

/** Fait avancer l'import jusqu'à la fin ou jusqu'à `deadline`. Ne lève jamais : l'erreur est enregistrée sur l'import. */
export async function advanceImport(importId: string, deadline: number): Promise<void> {
  const db = supabaseAdmin();
  const { data } = await db.from("fb_imports").select("*").eq("id", importId).maybeSingle();
  const imp = data as FbImport | null;
  if (!imp || imp.status === "termine") return;
  try {
    const token = await apifyToken(db, imp.workspace_id);
    if (!token) throw new Error("Apify n'est pas connecté : Réglages › Intégrations.");
    let status = imp.status === "erreur" ? await resumeStep(db, imp.id) : imp.status;
    await update(db, imp.id, { status, last_error: null });

    if (status === "extraction" || status === "tri") {
      if (!(await extractAndTriage(db, imp, token, deadline))) return;
      status = "enrichissement";
    }
    if (status === "enrichissement") {
      if (!(await enrich(db, imp, token, deadline))) return;
      status = "redaction";
    }
    if (status === "redaction") {
      if (!(await draftAll(db, imp, deadline))) return;
      await update(db, imp.id, { status: "termine" });
    }
  } catch (e) {
    console.error("advanceImport", importId, e);
    await update(db, imp.id, { status: "erreur", last_error: msg(e).slice(0, 400) });
  }
}

/** Après une erreur : on reprend à la première étape inachevée. */
async function resumeStep(db: Db, id: string): Promise<FbImport["status"]> {
  const { data: leads } = await db.from("fb_leads").select("enrich_status,draft_body").eq("import_id", id);
  if (!leads?.length) return "extraction";
  if (leads.some((l) => l.enrich_status === "pending")) return "enrichissement";
  return "redaction";
}

// ───────────── Extraction et tri ─────────────

async function extractAndTriage(db: Db, imp: FbImport, token: string, deadline: number): Promise<boolean> {
  let runId = imp.comments_run_id;
  if (!runId) {
    runId = await startActor(token, COMMENTS_ACTOR, commentsInput(imp.post_url, MAX_COMMENTS));
    await update(db, imp.id, { comments_run_id: runId, status: "extraction" });
  }
  const items = await awaitRun(token, runId, deadline - 60_000).catch(async (e) => {
    await update(db, imp.id, { comments_run_id: null }); // exécution en échec : la reprise en relancera une
    throw e;
  }); // garder du temps pour le tri
  if (!items) return false;

  const { comments, postTitle } = parseCommentItems(items);
  await update(db, imp.id, { status: "tri", comments_total: comments.length, ...(imp.topic ? {} : { topic: postTitle }) });
  if (!comments.length) throw new Error("Aucun commentaire lisible : le post est-il public ? Les posts de groupes privés et de profils non publics ne sont pas accessibles.");

  const pros = await triageComments(comments);
  const rows = pros.map((p) => {
    const c = comments[p.index];
    return {
      workspace_id: imp.workspace_id,
      import_id: imp.id,
      author_name: c.author,
      author_url: c.authorUrl,
      comment_text: c.text || null,
      business_name: p.business_name,
      activity: p.activity,
      city: p.city,
    };
  });
  if (rows.length) {
    const { error } = await db.from("fb_leads").upsert(rows, { onConflict: "import_id,author_name", ignoreDuplicates: true });
    if (error) throw new Error(error.message);
  }
  await update(db, imp.id, { status: "enrichissement", pros_kept: rows.length, individuals_skipped: comments.length - rows.length });
  return true;
}

// ───────────── Enrichissement : site, page LinkedIn, adresse générique ─────────────

type LeadRow = { id: string; business_name: string; activity: string | null; city: string | null; website: string | null; comment_text: string | null };

async function enrich(db: Db, imp: FbImport, token: string, deadline: number): Promise<boolean> {
  const { data } = await db.from("fb_leads").select("id,business_name,activity,city,website,comment_text").eq("import_id", imp.id).eq("enrich_status", "pending");
  const leads = (data ?? []) as LeadRow[];
  if (!leads.length) return true;

  // Une seule exécution Google pour tout l'import : 2 requêtes par entreprise (site, LinkedIn)
  let runId = imp.search_run_id;
  if (!runId) {
    const queries = leads.flatMap((l) => Object.values(searchQueries(l)));
    runId = await startActor(token, SEARCH_ACTOR, searchInput([...new Set(queries)], imp.country));
    await update(db, imp.id, { search_run_id: runId });
  }
  const items = await awaitRun(token, runId, deadline - 45_000).catch(async (e) => {
    await update(db, imp.id, { search_run_id: null });
    throw e;
  });
  if (!items) return false;
  const results = parseSearchItems(items);

  await pool(leads, 4, deadline - 10_000, async (l) => {
    const q = searchQueries(l);
    const website = pickWebsite(results.get(q.site) ?? [], l.business_name);
    const linkedin = pickLinkedin([...(results.get(q.linkedin) ?? []), ...(results.get(q.site) ?? [])], l.business_name);
    let email: string | null = null;
    if (website) {
      const found = await findContactOnWebsite(website).catch(() => ({ email: null }));
      email = isGenericEmail(found.email) ? found.email : null; // jamais d'adresse nominative
    }
    await db.from("fb_leads").update({ website, linkedin_url: linkedin, email, enrich_status: "done" }).eq("id", l.id);
  });
  const { count } = await db.from("fb_leads").select("id", { count: "exact", head: true }).eq("import_id", imp.id).eq("enrich_status", "pending");
  if (count) return false;
  await update(db, imp.id, { status: "redaction" });
  return true;
}

// ───────────── Rédaction ─────────────

async function draftAll(db: Db, imp: FbImport, deadline: number): Promise<boolean> {
  const { data } = await db.from("fb_leads").select("id,business_name,activity,city,website,comment_text").eq("import_id", imp.id).is("draft_body", null).neq("status", "ecarte");
  const leads = (data ?? []) as LeadRow[];
  if (!leads.length) return true;
  const [{ data: s }, { data: ws }] = await Promise.all([
    db.from("ai_settings").select("*").eq("workspace_id", imp.workspace_id).maybeSingle(),
    db.from("workspaces").select("name").eq("id", imp.workspace_id).maybeSingle(),
  ]);
  const settings = { ...DEFAULT_AI_SETTINGS, ...(s ?? {}) } as AiSettings;
  const company = (ws?.name as string | undefined) ?? "FLUGIA";
  let failures = 0;
  await pool(leads, 3, deadline - 15_000, async (l) => {
    try {
      const d = await draftLeadMessage({
        settings,
        sender: { name: imp.sender_name || company, company },
        topic: imp.topic,
        link: imp.share_link,
        lead: { business_name: l.business_name, activity: l.activity, city: l.city, comment: l.comment_text },
      });
      await db.from("fb_leads").update({ draft_subject: d.subject, draft_body: d.body, linkedin_note: d.linkedin_note }).eq("id", l.id);
    } catch (e) {
      failures++;
      console.error("draftLeadMessage", l.id, e);
    }
  });
  const { count } = await db.from("fb_leads").select("id", { count: "exact", head: true }).eq("import_id", imp.id).is("draft_body", null).neq("status", "ecarte");
  if (count && failures) throw new Error(`${count} message(s) non rédigé(s) : cliquez sur « Reprendre ».`);
  return !count;
}
