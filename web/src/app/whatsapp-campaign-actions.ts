"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { STATUSES } from "@/lib/prospects/taxonomy";
import { isContactCountry } from "@/lib/prospects/maps/origins";
import { explainMetaError } from "@/lib/whatsapp/meta";
import { WaError } from "@/lib/whatsapp/server";
import { removeTemplate, submitTemplate, syncTemplates } from "@/lib/whatsapp/templates";
import { buildAudience, launchCampaign, sendCampaignBatch, type Audience } from "@/lib/whatsapp/campaigns";
import { isTrigger, sanitizeActions } from "@/lib/whatsapp/automations/rules";
import { templateVarCount, toTemplateName, VAR_FIELDS, type VarSpec } from "@/lib/whatsapp/util";

type Result = { ok?: boolean; error?: string; message?: string } | null;
const msg = (e: unknown) => (e instanceof WaError ? e.message : explainMetaError(e));

async function viewer() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  return v;
}
async function admin() {
  const v = await viewer();
  if (v.role === "member") throw new Error("Réservé aux administrateurs.");
  return v;
}

// ───────────── Modèles ─────────────

export async function syncWaTemplates(): Promise<Result> {
  try {
    const v = await viewer();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const r = await syncTemplates(supabaseAdmin(), v.workspace.id);
    revalidatePath("/whatsapp/modeles");
    if (r.errors.length) return { error: r.errors.join(" · ") };
    return { ok: true, message: `${r.count} modèle${r.count > 1 ? "s" : ""} synchronisé${r.count > 1 ? "s" : ""} depuis Meta.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function createWaTemplate(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const name = toTemplateName(String(form.get("name") ?? ""));
    const body = String(form.get("body") ?? "").trim();
    const language = String(form.get("language") ?? "fr");
    const category = form.get("category") === "UTILITY" ? "UTILITY" : "MARKETING";
    const header = String(form.get("header") ?? "").trim().slice(0, 60) || null;
    const footer = String(form.get("footer") ?? "").trim().slice(0, 60) || null;
    const quickReplies = String(form.get("quick_replies") ?? "")
      .split(/\n+/)
      .map((s) => s.trim().slice(0, 25))
      .filter(Boolean)
      .slice(0, 3);
    if (!name) return { error: "Donnez un nom au modèle (lettres, chiffres, tirets bas)." };
    if (body.length < 10 || body.length > 1024) return { error: "Le message doit faire entre 10 et 1 024 caractères." };
    if (/^\s*\{\{|\}\}\s*$/.test(body)) return { error: "Meta refuse un message qui commence ou finit par une variable : ajoutez du texte avant et après." };
    const count = templateVarCount(body);
    const examples = Array.from({ length: count }, (_, i) => String(form.get(`example_${i + 1}`) ?? "").trim()).map((x, i) => x || `exemple ${i + 1}`);
    await submitTemplate(supabaseAdmin(), { workspaceId: v.workspace.id, numberId: String(form.get("number_id") ?? ""), name, language, category, body, examples, header, footer, quickReplies });
    revalidatePath("/whatsapp/modeles");
    return { ok: true, message: `Modèle « ${name} » envoyé à Meta pour validation (en général quelques minutes, jusqu'à 24 h).` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function deleteWaTemplate(id: string): Promise<Result> {
  try {
    const v = await admin();
    await removeTemplate(supabaseAdmin(), v.workspace.id, id);
    revalidatePath("/whatsapp/modeles");
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

// ───────────── Campagnes ─────────────

function parseAudience(form: FormData): Audience {
  const source = form.get("source") === "recrutement" ? "recrutement" : "maps";
  const country = String(form.get("country") ?? "");
  return {
    source,
    list_id: source === "maps" ? String(form.get("list_id") ?? "") || null : null,
    statuses: form.getAll("statuses").map(String).filter((s) => STATUSES.some((x) => x.key === s)),
    country: isContactCountry(country) ? country : null,
    exclude_days: Math.min(365, Math.max(0, Number(form.get("exclude_days") ?? 30) || 0)),
  };
}

/** Nombre de destinataires et exemples, avant de créer la campagne. */
export async function previewWaAudience(form: FormData): Promise<{ count?: number; sample?: string[]; excluded?: { duplicates: number; optout: number; recent: number }; error?: string }> {
  try {
    const v = await viewer();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const numberId = String(form.get("number_id") ?? "");
    const { data: n } = await (await supabaseServer()).from("wa_numbers").select("country").eq("id", numberId).eq("workspace_id", v.workspace.id).maybeSingle();
    if (!n) return { error: "Choisissez un numéro." };
    const r = await buildAudience(supabaseAdmin(), v.workspace.id, parseAudience(form), n.country);
    return { count: r.recipients.length, sample: r.recipients.slice(0, 5).map((x) => x.name), excluded: r.excluded };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function createWaCampaign(_prev: Result, form: FormData): Promise<Result> {
  let id: string | null = null;
  try {
    const v = await viewer();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const sb = await supabaseServer();
    const name = String(form.get("name") ?? "").trim().slice(0, 120);
    const numberId = String(form.get("number_id") ?? "");
    const templateId = String(form.get("template_id") ?? "");
    if (!name) return { error: "Donnez un nom à la campagne." };
    const [{ data: n }, { data: t }] = await Promise.all([
      sb.from("wa_numbers").select("id,waba_id").eq("id", numberId).eq("workspace_id", v.workspace.id).maybeSingle(),
      sb.from("wa_templates").select("id,waba_id,status,var_count").eq("id", templateId).eq("workspace_id", v.workspace.id).maybeSingle(),
    ]);
    if (!n) return { error: "Choisissez un numéro qui vous est attribué." };
    if (!t || t.status !== "APPROVED") return { error: "Choisissez un modèle approuvé par Meta." };
    if (t.waba_id !== n.waba_id) return { error: "Le modèle et le numéro doivent appartenir au même compte WhatsApp Business." };
    const variables: VarSpec[] = Array.from({ length: t.var_count }, (_, i) => {
      const field = String(form.get(`var_${i + 1}`) ?? "nom");
      return { field: (VAR_FIELDS.some((f) => f.key === field) ? field : "nom") as VarSpec["field"], text: String(form.get(`var_${i + 1}_text`) ?? "").slice(0, 200) || undefined };
    });
    const daily = Math.min(10000, Math.max(1, Number(form.get("daily_limit") ?? 200) || 200));
    const { data, error } = await sb
      .from("wa_campaigns")
      .insert({ workspace_id: v.workspace.id, number_id: n.id, template_id: t.id, name, audience: parseAudience(form), variables, daily_limit: daily, created_by: v.user_id })
      .select("id")
      .single();
    if (error) return { error: error.message };
    id = data.id;
  } catch (e) {
    return { error: msg(e) };
  }
  revalidatePath("/whatsapp/campagnes");
  redirect(`/whatsapp/campagnes/${id}`);
}

async function ownCampaign(id: string) {
  const v = await viewer();
  const { data } = await (await supabaseServer()).from("wa_campaigns").select("id,status").eq("id", id).eq("workspace_id", v.workspace.id).maybeSingle();
  if (!data) throw new WaError("Campagne introuvable.");
  return data;
}

function sendInBackground(id: string) {
  after(() => sendCampaignBatch(supabaseAdmin(), id, Date.now() + 270_000).catch((e) => console.error("sendCampaignBatch", e)));
}

export async function launchWaCampaign(id: string): Promise<Result> {
  try {
    await ownCampaign(id);
    const n = await launchCampaign(supabaseAdmin(), id);
    sendInBackground(id);
    revalidatePath(`/whatsapp/campagnes/${id}`);
    revalidatePath("/whatsapp/campagnes");
    return { ok: true, message: `Campagne lancée : ${n} destinataire${n > 1 ? "s" : ""}. Les envois partent en arrière-plan.` };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function setWaCampaignState(id: string, action: "pause" | "resume" | "cancel"): Promise<Result> {
  try {
    const c = await ownCampaign(id);
    const next = { pause: "paused", resume: "sending", cancel: "cancelled" }[action];
    if (action === "pause" && c.status !== "sending") return { error: "La campagne n'est pas en cours." };
    if (action === "resume" && c.status !== "paused") return { error: "La campagne n'est pas en pause." };
    const { error } = await supabaseAdmin().from("wa_campaigns").update({ status: next, ...(action === "resume" ? { last_error: null } : {}), ...(action === "cancel" ? { finished_at: new Date().toISOString() } : {}) }).eq("id", id);
    if (error) return { error: error.message };
    if (action === "resume") sendInBackground(id);
    revalidatePath(`/whatsapp/campagnes/${id}`);
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function deleteWaCampaign(id: string) {
  const c = await ownCampaign(id);
  if (c.status === "draft") await (await supabaseServer()).from("wa_campaigns").delete().eq("id", id);
  revalidatePath("/whatsapp/campagnes");
  redirect("/whatsapp/campagnes");
}

// ───────────── Automatisations ─────────────

export async function saveWaAutomation(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const id = String(form.get("id") ?? "") || null;
    const name = String(form.get("name") ?? "").trim().slice(0, 120);
    const trigger = String(form.get("trigger") ?? "");
    if (!name) return { error: "Donnez un nom à l'automatisation." };
    if (!isTrigger(trigger)) return { error: "Choisissez un déclencheur." };
    const keywords = String(form.get("keywords") ?? "")
      .split(/[\n,;]+/)
      .map((s) => s.trim().slice(0, 60))
      .filter(Boolean)
      .slice(0, 30);
    if (trigger === "keyword" && !keywords.length) return { error: "Indiquez au moins un mot-clé." };
    const raw = [1, 2, 3].map((i) => {
      const type = String(form.get(`action_${i}`) ?? "");
      const templateVars = Array.from({ length: 10 }, (_, k) => String(form.get(`action_${i}_var_${k + 1}`) ?? "")).filter(Boolean);
      return {
        type,
        text: form.get(`action_${i}_text`),
        template_id: form.get(`action_${i}_template`),
        variables: templateVars.map((field, k) => ({ field, text: String(form.get(`action_${i}_var_${k + 1}_text`) ?? "") })),
        status: form.get(`action_${i}_status`),
        user_id: form.get(`action_${i}_user`),
      };
    });
    const actions = sanitizeActions(raw);
    if (!actions.length) return { error: "Ajoutez au moins une action complète." };
    if (trigger === "no_reply" && actions.some((a) => a.type === "reply")) return { error: "Une relance après un délai doit utiliser un modèle validé : la fenêtre de 24 h est fermée." };
    const delay = Math.min(2160, Math.max(1, Number(form.get("delay_hours") ?? 72) || 72));
    const numberId = String(form.get("number_id") ?? "") || null;
    const row = { workspace_id: v.workspace.id, name, trigger, keywords, delay_hours: delay, actions, number_id: numberId };
    const sb = await supabaseServer();
    const { error } = id ? await sb.from("wa_automations").update(row).eq("id", id).eq("workspace_id", v.workspace.id) : await sb.from("wa_automations").insert({ ...row, active: true, created_by: v.user_id });
    if (error) return { error: error.message };
    revalidatePath("/whatsapp/automatisations");
    return { ok: true, message: "Automatisation enregistrée." };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function toggleWaAutomation(id: string, active: boolean) {
  const v = await admin();
  await (await supabaseServer()).from("wa_automations").update({ active }).eq("id", id).eq("workspace_id", v.workspace.id);
  revalidatePath("/whatsapp/automatisations");
}

export async function deleteWaAutomation(id: string) {
  const v = await admin();
  await (await supabaseServer()).from("wa_automations").delete().eq("id", id).eq("workspace_id", v.workspace.id);
  revalidatePath("/whatsapp/automatisations");
}
