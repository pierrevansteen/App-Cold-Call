import "server-only";
import { createTemplate, deleteTemplate, listTemplates, type MetaTemplate } from "./meta";
import { numberWithToken, WaError, type Db } from "./server";
import { templateVarCount } from "./util";

/** Modèles de messages : synchronisés depuis Meta (seule source de vérité pour leur statut d'approbation). */

export interface WaTemplate {
  id: string;
  workspace_id: string;
  waba_id: string;
  meta_id: string | null;
  name: string;
  language: string;
  category: string | null;
  status: string;
  header: string | null;
  body: string | null;
  footer: string | null;
  buttons: { type: string; text: string }[];
  var_count: number;
  rejected_reason: string | null;
  synced_at: string | null;
}

export const TEMPLATE_COLS = "id,workspace_id,waba_id,meta_id,name,language,category,status,header,body,footer,buttons,var_count,rejected_reason,synced_at";

export const TEMPLATE_STATUS: Record<string, { label: string; tone: string }> = {
  APPROVED: { label: "Approuvé", tone: "bg-good-bg text-good" },
  PENDING: { label: "En validation", tone: "bg-warn-bg text-warn" },
  IN_APPEAL: { label: "En appel", tone: "bg-warn-bg text-warn" },
  REJECTED: { label: "Refusé", tone: "bg-bad-bg text-bad" },
  PAUSED: { label: "En pause", tone: "bg-warn-bg text-warn" },
  DISABLED: { label: "Désactivé", tone: "bg-softer text-muted" },
};

function rowFrom(t: MetaTemplate, workspaceId: string, wabaId: string) {
  const comp = (type: string) => t.components?.find((c) => c.type === type);
  const header = comp("HEADER");
  const body = comp("BODY")?.text ?? null;
  return {
    workspace_id: workspaceId,
    waba_id: wabaId,
    meta_id: t.id,
    name: t.name,
    language: t.language,
    category: t.category ?? null,
    status: t.status,
    header: header?.format === "TEXT" ? (header.text ?? null) : header ? `[${(header.format ?? "média").toLowerCase()}]` : null,
    body,
    footer: comp("FOOTER")?.text ?? null,
    buttons: (comp("BUTTONS")?.buttons ?? []).map((b) => ({ type: b.type, text: b.text })),
    components: t.components ?? [],
    var_count: templateVarCount(body),
    rejected_reason: t.rejected_reason && t.rejected_reason !== "NONE" ? t.rejected_reason : null,
    synced_at: new Date().toISOString(),
  };
}

/** Récupère les modèles de chaque compte WhatsApp Business de l'espace. */
export async function syncTemplates(db: Db, workspaceId: string): Promise<{ count: number; errors: string[] }> {
  const { data: numbers } = await db.from("wa_numbers").select("id,waba_id").eq("workspace_id", workspaceId).neq("status", "disabled");
  const byWaba = new Map<string, string>();
  for (const n of numbers ?? []) if (!byWaba.has(n.waba_id)) byWaba.set(n.waba_id, n.id);
  let count = 0;
  const errors: string[] = [];
  for (const [wabaId, numberId] of byWaba) {
    try {
      const { token } = await numberWithToken(db, numberId);
      const remote = await listTemplates({ accessToken: token, wabaId });
      if (remote.length) {
        const { error } = await db.from("wa_templates").upsert(remote.map((t) => rowFrom(t, workspaceId, wabaId)), { onConflict: "workspace_id,waba_id,name,language" });
        if (error) throw new Error(error.message);
      }
      const keep = new Set(remote.map((t) => `${t.name}|${t.language}`));
      const { data: local } = await db.from("wa_templates").select("id,name,language").eq("workspace_id", workspaceId).eq("waba_id", wabaId);
      const gone = (local ?? []).filter((l) => !keep.has(`${l.name}|${l.language}`)).map((l) => l.id);
      if (gone.length) await db.from("wa_templates").delete().in("id", gone);
      count += remote.length;
    } catch (e) {
      errors.push(e instanceof Error ? e.message : String(e));
    }
  }
  return { count, errors };
}

export async function submitTemplate(
  db: Db,
  a: { workspaceId: string; numberId: string; name: string; language: string; category: "MARKETING" | "UTILITY"; body: string; examples: string[]; header: string | null; footer: string | null; quickReplies: string[] },
) {
  const { number, token } = await numberWithToken(db, a.numberId);
  if (number.workspace_id !== a.workspaceId) throw new WaError("Numéro introuvable.");
  const r = await createTemplate({ accessToken: token, wabaId: number.waba_id, name: a.name, language: a.language, category: a.category, body: a.body, bodyExamples: a.examples, header: a.header, footer: a.footer, quickReplies: a.quickReplies });
  await db.from("wa_templates").upsert(
    {
      workspace_id: a.workspaceId,
      waba_id: number.waba_id,
      meta_id: r.id,
      name: a.name,
      language: a.language,
      category: r.category ?? a.category,
      status: r.status ?? "PENDING",
      header: a.header,
      body: a.body,
      footer: a.footer,
      buttons: a.quickReplies.map((t) => ({ type: "QUICK_REPLY", text: t })),
      var_count: templateVarCount(a.body),
      synced_at: new Date().toISOString(),
    },
    { onConflict: "workspace_id,waba_id,name,language" },
  );
}

export async function removeTemplate(db: Db, workspaceId: string, templateId: string) {
  const { data: t } = await db.from("wa_templates").select("id,waba_id,name,meta_id").eq("id", templateId).eq("workspace_id", workspaceId).maybeSingle();
  if (!t) throw new WaError("Modèle introuvable.");
  const { data: n } = await db.from("wa_numbers").select("id").eq("workspace_id", workspaceId).eq("waba_id", t.waba_id).limit(1).maybeSingle();
  if (n) {
    const { token } = await numberWithToken(db, n.id);
    await deleteTemplate({ accessToken: token, wabaId: t.waba_id, name: t.name, metaId: t.meta_id });
  }
  await db.from("wa_templates").delete().eq("id", t.id);
}
