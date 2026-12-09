import "server-only";
import { conversationAudience, conversationLink, notifyUsers, prospectContext, sendOutbound, type Db, type WaConversation } from "../server";
import { fillPlaceholders, formatWaId, isWindowOpen, resolveVar } from "../util";
import { matchesInbound, noReplyDue, sendsMessage, type Automation, type AutomationAction } from "./rules";

/**
 * Exécution des automatisations WhatsApp.
 * - Messages reçus : appelée par le webhook, avant l'agent IA (si une règle a répondu, l'IA ne répond pas).
 * - Relances « pas de réponse » : appelée par la tâche planifiée.
 * Chaque (règle, conversation, événement) ne s'exécute qu'une fois (table wa_automation_runs).
 */

const AUTO_COLS = "id,workspace_id,number_id,name,active,trigger,keywords,delay_hours,actions,run_count,last_run_at";

async function claimRun(db: Db, rule: Automation, conv: WaConversation, key: string): Promise<boolean> {
  const { data } = await db
    .from("wa_automation_runs")
    .upsert({ automation_id: rule.id, workspace_id: rule.workspace_id, conversation_id: conv.id, trigger_key: key, status: "ok" }, { onConflict: "automation_id,conversation_id,trigger_key", ignoreDuplicates: true })
    .select("id");
  return !!data?.length;
}

async function finishRun(db: Db, rule: Automation, conv: WaConversation, key: string, status: "ok" | "error" | "skipped", detail: string | null) {
  await db.from("wa_automation_runs").update({ status, detail: detail?.slice(0, 500) ?? null }).eq("automation_id", rule.id).eq("conversation_id", conv.id).eq("trigger_key", key);
  await db.from("wa_automations").update({ run_count: (rule.run_count ?? 0) + 1, last_run_at: new Date().toISOString() }).eq("id", rule.id);
}

/** Exécute les actions d'une règle ; renvoie si un message a été envoyé. */
async function execute(db: Db, rule: Automation, conv: WaConversation, optedOut: boolean): Promise<{ sent: boolean; detail: string | null }> {
  let sent = false;
  const notes: string[] = [];
  const ctx = await prospectContext(db, conv);
  for (const a of rule.actions as AutomationAction[]) {
    try {
      if (sendsMessage(a) && optedOut) {
        notes.push("contact désinscrit : aucun envoi");
        continue;
      }
      switch (a.type) {
        case "reply":
          if (!isWindowOpen(conv.last_inbound_at)) {
            notes.push("réponse non envoyée : fenêtre de 24 h fermée");
            break;
          }
          await sendOutbound(db, { conversationId: conv.id, kind: "text", text: fillPlaceholders(a.text, ctx), automationId: rule.id });
          sent = true;
          break;
        case "template": {
          const { data: t } = await db.from("wa_templates").select("name,language,body,header,status").eq("id", a.template_id).maybeSingle();
          if (!t || t.status !== "APPROVED") {
            notes.push("modèle introuvable ou non approuvé");
            break;
          }
          await sendOutbound(db, { conversationId: conv.id, kind: "template", template: t, params: (a.variables ?? []).map((v) => resolveVar(v, ctx)), automationId: rule.id });
          sent = true;
          break;
        }
        case "status":
          if (conv.prospect_id && conv.prospect_source) {
            const table = conv.prospect_source === "maps" ? "maps_prospects" : "prospect_companies";
            await db.from(table).update({ status: a.status }).eq("id", conv.prospect_id).eq("workspace_id", conv.workspace_id);
          } else notes.push("pas de prospect rattaché : statut inchangé");
          break;
        case "assign":
          await db.from("wa_conversations").update({ assigned_to: a.user_id }).eq("id", conv.id);
          conv.assigned_to = a.user_id;
          break;
        case "notify":
          await notifyUsers(db, await conversationAudience(db, conv), `WhatsApp · ${rule.name} : ${conv.profile_name || formatWaId(conv.wa_id)}`, conversationLink(conv.id));
          break;
        case "pause_ai":
          await db.from("wa_conversations").update({ ai_paused: true, ai_handoff_reason: `automatisation « ${rule.name} »`, ai_handoff_at: new Date().toISOString() }).eq("id", conv.id);
          conv.ai_paused = true;
          break;
        case "note":
          if (conv.prospect_id && conv.prospect_source)
            await db.from("prospect_notes").insert({ workspace_id: conv.workspace_id, source: conv.prospect_source, prospect_id: conv.prospect_id, kind: "comment", comment: fillPlaceholders(a.text, ctx), status: ctx.statusKey });
          break;
      }
    } catch (e) {
      notes.push(e instanceof Error ? e.message : String(e));
    }
  }
  return { sent, detail: notes.join(" · ") || null };
}

async function isOptedOut(db: Db, conv: WaConversation) {
  const { data } = await db.from("wa_optouts").select("wa_id").eq("workspace_id", conv.workspace_id).eq("wa_id", conv.wa_id).maybeSingle();
  return !!data;
}

/** Règles déclenchées par un message reçu. Renvoie `replied` si une règle a envoyé un message (l'IA se tait alors). */
export async function runInboundAutomations(db: Db, conv: WaConversation, ev: { wamid: string; text: string | null; firstContact: boolean }): Promise<{ replied: boolean }> {
  let replied = false;
  try {
    const { data } = await db.from("wa_automations").select(AUTO_COLS).eq("workspace_id", conv.workspace_id).eq("active", true).neq("trigger", "no_reply");
    const rules = ((data ?? []) as Automation[]).filter((r) => matchesInbound(r, { numberId: conv.number_id, text: ev.text, firstContact: ev.firstContact }));
    if (!rules.length) return { replied };
    const optedOut = await isOptedOut(db, conv);
    for (const rule of rules) {
      if (!(await claimRun(db, rule, conv, ev.wamid))) continue;
      const r = await execute(db, rule, conv, optedOut);
      replied ||= r.sent;
      await finishRun(db, rule, conv, ev.wamid, r.detail && !r.sent && rule.actions.some(sendsMessage) ? "skipped" : "ok", r.detail);
    }
  } catch (e) {
    console.error("[whatsapp automations]", e);
  }
  return { replied };
}

/** Relances « pas de réponse » de tous les espaces (tâche planifiée). */
export async function runNoReplyAutomations(db: Db, deadline: number): Promise<{ checked: number; ran: number }> {
  const { data } = await db.from("wa_automations").select(AUTO_COLS).eq("active", true).eq("trigger", "no_reply");
  let checked = 0;
  let ran = 0;
  for (const rule of (data ?? []) as Automation[]) {
    if (Date.now() > deadline) break;
    const now = Date.now();
    const newest = new Date(now - rule.delay_hours * 3_600_000).toISOString();
    const oldest = new Date(now - (rule.delay_hours + 24 * 30) * 3_600_000).toISOString();
    let q = db.from("wa_conversations").select("*").eq("workspace_id", rule.workspace_id).eq("last_direction", "out").lte("last_outbound_at", newest).gte("last_outbound_at", oldest).limit(300);
    if (rule.number_id) q = q.eq("number_id", rule.number_id);
    const { data: convs } = await q;
    for (const conv of (convs ?? []) as WaConversation[]) {
      if (Date.now() > deadline) break;
      checked++;
      if (!noReplyDue(rule, conv, now)) continue;
      // Une seule relance par règle tant que le contact n'a pas répondu (sinon la relance relancerait la relance)
      const key = `noreply:${conv.last_inbound_at ?? "jamais"}`;
      if (!(await claimRun(db, rule, conv, key))) continue;
      const r = await execute(db, rule, conv, await isOptedOut(db, conv));
      await finishRun(db, rule, conv, key, r.detail && !r.sent ? "skipped" : "ok", r.detail);
      ran++;
    }
  }
  return { checked, ran };
}
