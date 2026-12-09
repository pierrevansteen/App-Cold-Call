import "server-only";
import { phoneKind, toInternational } from "@/lib/phone";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";
import { INDUSTRY_LABEL } from "@/lib/prospects/taxonomy";
import { getOrCreateConversation, notifyUsers, sendOutbound, WaError, type Db, type WaNumber } from "./server";
import { firstName, resolveVar, type VarContext, type VarSpec } from "./util";

/**
 * Campagnes WhatsApp : un modèle validé envoyé à une sélection de prospects (mobiles uniquement).
 * Les envois respectent une limite par 24 h (celle de votre palier Meta : 250, 1 000, 10 000…), excluent les contacts
 * désinscrits (« STOP ») et ceux à qui l'on a écrit récemment. Les réponses arrivent dans la boîte de réception.
 */

export type Audience = {
  source: "maps" | "recrutement";
  list_id?: string | null;
  statuses: string[];
  country?: string | null;
  exclude_days: number;
};

export type Recipient = { prospect_source: "maps" | "recrutement"; prospect_id: string; contact_id: string | null; wa_id: string; name: string; ctx: VarContext };

const PAGE = 1000;
const MAX = 5000;

async function paged<T>(fetchPage: (from: number, to: number) => PromiseLike<{ data: T[] | null }>): Promise<T[]> {
  const out: T[] = [];
  for (let from = 0; from < MAX; from += PAGE) {
    const { data } = await fetchPage(from, from + PAGE - 1);
    out.push(...(data ?? []));
    if (!data || data.length < PAGE) break;
  }
  return out;
}

/** Destinataires d'une audience (avant exclusions). */
async function candidates(db: Db, workspaceId: string, a: Audience, defaultCountry: string | null): Promise<Recipient[]> {
  const out: Recipient[] = [];
  if (a.source === "maps") {
    const rows = await paged<{ id: string; name: string; phone: string | null; country: string | null; city: string | null; category: string | null }>((from, to) => {
      let q = db.from("maps_prospects").select("id,name,phone,country,city,category").eq("workspace_id", workspaceId).eq("phone_type", "mobile").order("first_seen_at").range(from, to);
      if (a.list_id) q = q.contains("list_ids", [a.list_id]);
      if (a.statuses.length) q = q.in("status", a.statuses);
      if (a.country) q = q.eq("country", a.country);
      return q;
    });
    for (const p of rows) {
      const wa = toInternational(p.phone, p.country ?? defaultCountry);
      if (!wa) continue;
      out.push({ prospect_source: "maps", prospect_id: p.id, contact_id: null, wa_id: wa, name: p.name, ctx: { nom: p.name, ville: p.city, categorie: p.category ? (MAPS_CATEGORIES[p.category]?.label ?? null) : null, prenom: null } });
    }
    return out;
  }
  type Row = { id: string; company_id: string; full_name: string; phone: string | null; mobile: string | null; prospect_companies: { name: string; city: string | null; country: string | null; status: string; industry: string | null; industry_label: string | null } | null };
  const rows = await paged<Row>((from, to) =>
    db
      .from("prospect_contacts")
      .select("id,company_id,full_name,phone,mobile,prospect_companies!inner(name,city,country,status,industry,industry_label)")
      .eq("workspace_id", workspaceId)
      .order("created_at")
      .range(from, to) as unknown as PromiseLike<{ data: Row[] | null }>,
  );
  for (const r of rows) {
    const c = r.prospect_companies;
    if (!c) continue;
    if (a.statuses.length && !a.statuses.includes(c.status)) continue;
    if (a.country && c.country !== a.country) continue;
    const country = c.country ?? defaultCountry;
    const phone = [r.mobile, r.phone].find((p) => phoneKind(p, country) === "mobile");
    const wa = phone ? toInternational(phone, country) : null;
    if (!wa) continue;
    out.push({
      prospect_source: "recrutement",
      prospect_id: r.company_id,
      contact_id: r.id,
      wa_id: wa,
      name: `${r.full_name} (${c.name})`,
      ctx: { prenom: firstName(r.full_name), nom: c.name, ville: c.city, categorie: c.industry_label ?? (c.industry ? INDUSTRY_LABEL[c.industry] : null) },
    });
  }
  return out;
}

/** Audience après exclusions : doublons, désinscrits, contacts avec un échange WhatsApp récent. */
export async function buildAudience(db: Db, workspaceId: string, a: Audience, defaultCountry: string | null): Promise<{ recipients: Recipient[]; excluded: { duplicates: number; optout: number; recent: number } }> {
  const all = await candidates(db, workspaceId, a, defaultCountry);
  const seen = new Set<string>();
  const uniq = all.filter((r) => (seen.has(r.wa_id) ? false : (seen.add(r.wa_id), true)));
  const { data: opt } = await db.from("wa_optouts").select("wa_id").eq("workspace_id", workspaceId).limit(10000);
  const optSet = new Set((opt ?? []).map((o) => o.wa_id as string));
  let recentSet = new Set<string>();
  if (a.exclude_days > 0) {
    const since = new Date(Date.now() - a.exclude_days * 86_400_000).toISOString();
    const { data: recent } = await db.from("wa_conversations").select("wa_id").eq("workspace_id", workspaceId).gte("last_message_at", since).limit(10000);
    recentSet = new Set((recent ?? []).map((r) => r.wa_id as string));
  }
  const recipients = uniq.filter((r) => !optSet.has(r.wa_id) && !recentSet.has(r.wa_id));
  return {
    recipients,
    excluded: { duplicates: all.length - uniq.length, optout: uniq.filter((r) => optSet.has(r.wa_id)).length, recent: uniq.filter((r) => !optSet.has(r.wa_id) && recentSet.has(r.wa_id)).length },
  };
}

/** Lancement : la liste des destinataires est figée, puis les envois commencent. */
export async function launchCampaign(db: Db, campaignId: string): Promise<number> {
  const { data: c } = await db.from("wa_campaigns").select("*, wa_numbers(country), wa_templates(status,var_count)").eq("id", campaignId).single();
  if (!c) throw new WaError("Campagne introuvable.");
  if (c.status !== "draft") throw new WaError("Cette campagne a déjà été lancée.");
  if (c.wa_templates?.status !== "APPROVED") throw new WaError("Le modèle de la campagne n'est pas (ou plus) approuvé par Meta.");
  const { data: creator } = c.created_by ? await db.from("profiles").select("full_name").eq("user_id", c.created_by).maybeSingle() : { data: null };
  const { recipients } = await buildAudience(db, c.workspace_id, c.audience as Audience, c.wa_numbers?.country ?? null);
  if (!recipients.length) throw new WaError("Aucun destinataire : élargissez la sélection (mobiles uniquement, hors désinscrits et contacts récents).");
  const specs = (c.variables ?? []) as VarSpec[];
  const rows = recipients.map((r) => ({
    campaign_id: c.id,
    workspace_id: c.workspace_id,
    prospect_source: r.prospect_source,
    prospect_id: r.prospect_id,
    contact_id: r.contact_id,
    wa_id: r.wa_id,
    name: r.name.slice(0, 200),
    vars: specs.map((s) => resolveVar(s, { ...r.ctx, expediteur: firstName(creator?.full_name) })),
  }));
  for (let i = 0; i < rows.length; i += 500) {
    const { error } = await db.from("wa_campaign_recipients").upsert(rows.slice(i, i + 500), { onConflict: "campaign_id,wa_id", ignoreDuplicates: true });
    if (error) throw new WaError(error.message);
  }
  await db.from("wa_campaigns").update({ status: "sending", started_at: new Date().toISOString(), last_error: null }).eq("id", c.id);
  await db.rpc("wa_campaign_refresh", { camp: c.id });
  return rows.length;
}

const pause = (ms: number) => new Promise((r) => setTimeout(r, ms));

/** Envoie le prochain lot (dans la limite des 24 h) jusqu'à l'échéance ; la suite reprend au prochain passage. */
export async function sendCampaignBatch(db: Db, campaignId: string, deadline: number): Promise<{ sent: number; failed: number; done: boolean }> {
  const { data: c } = await db.from("wa_campaigns").select("*, wa_templates(name,language,body,header,status)").eq("id", campaignId).single();
  if (!c || c.status !== "sending") return { sent: 0, failed: 0, done: false };
  const t = c.wa_templates as { name: string; language: string; body: string | null; header: string | null; status: string } | null;
  if (!t || t.status !== "APPROVED") {
    await db.from("wa_campaigns").update({ status: "paused", last_error: "Le modèle n'est plus approuvé par Meta : campagne mise en pause." }).eq("id", c.id);
    return { sent: 0, failed: 0, done: false };
  }
  const since = new Date(Date.now() - 86_400_000).toISOString();
  const { count: sentToday } = await db.from("wa_campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).gte("sent_at", since);
  const allowance = Math.max(0, c.daily_limit - (sentToday ?? 0));
  const { data: batch } = allowance ? await db.from("wa_campaign_recipients").select("*").eq("campaign_id", c.id).eq("status", "pending").order("id").limit(Math.min(allowance, 1000)) : { data: [] };
  const { data: opt } = await db.from("wa_optouts").select("wa_id").eq("workspace_id", c.workspace_id).limit(10000);
  const optSet = new Set((opt ?? []).map((o) => o.wa_id as string));
  const number = { id: c.number_id as string, workspace_id: c.workspace_id as string } as Pick<WaNumber, "id" | "workspace_id">;
  let sent = 0;
  let failed = 0;
  let consecutiveErrors = 0;
  for (const r of batch ?? []) {
    if (Date.now() > deadline) break;
    const now = new Date().toISOString();
    if (optSet.has(r.wa_id)) {
      await db.from("wa_campaign_recipients").update({ status: "skipped", error: "Désinscrit (STOP)", updated_at: now }).eq("id", r.id);
      continue;
    }
    try {
      const { conversation } = await getOrCreateConversation(db, { number, waId: r.wa_id, prospect: r.prospect_id ? { source: r.prospect_source, id: r.prospect_id, contactId: r.contact_id } : undefined });
      const m = await sendOutbound(db, { conversationId: conversation.id, kind: "template", template: t, params: r.vars as string[], campaignId: c.id, userId: null });
      await db.from("wa_campaign_recipients").update({ status: "sent", wamid: m.wamid, sent_at: now, error: null, updated_at: now }).eq("id", r.id);
      sent++;
      consecutiveErrors = 0;
    } catch (e) {
      const msg = e instanceof Error ? e.message : String(e);
      await db.from("wa_campaign_recipients").update({ status: "failed", error: msg.slice(0, 300), sent_at: now, updated_at: now }).eq("id", r.id);
      failed++;
      // Panne générale (jeton, blocage Meta, limite) : on s'arrête au lieu d'échouer sur toute la liste
      if (++consecutiveErrors >= 5) {
        await db.from("wa_campaigns").update({ status: "paused", last_error: `Mise en pause après 5 échecs de suite : ${msg}` }).eq("id", c.id);
        if (c.created_by) await notifyUsers(db, [c.created_by], `WhatsApp · Campagne « ${c.name} » mise en pause : ${msg}`, `/whatsapp/campagnes/${c.id}`);
        break;
      }
    }
    await pause(60);
  }
  await db.rpc("wa_campaign_refresh", { camp: c.id });
  const { count: left } = await db.from("wa_campaign_recipients").select("id", { count: "exact", head: true }).eq("campaign_id", c.id).eq("status", "pending");
  const done = !left;
  if (done) {
    await db.from("wa_campaigns").update({ status: "done", finished_at: new Date().toISOString() }).eq("id", c.id).eq("status", "sending");
    if (c.created_by) await notifyUsers(db, [c.created_by], `WhatsApp · Campagne « ${c.name} » terminée`, `/whatsapp/campagnes/${c.id}`);
  }
  return { sent, failed, done };
}

/** Toutes les campagnes en cours (tâche planifiée). */
export async function runCampaigns(db: Db, deadline: number) {
  const { data } = await db.from("wa_campaigns").select("id").eq("status", "sending").order("started_at");
  const out: Record<string, unknown> = {};
  for (const c of data ?? []) {
    if (Date.now() > deadline - 10_000) break;
    out[c.id] = await sendCampaignBatch(db, c.id, deadline).catch((e) => ({ error: e instanceof Error ? e.message : String(e) }));
  }
  return out;
}
