"use server";

import { revalidatePath } from "next/cache";
import { redirect } from "next/navigation";
import { cookies } from "next/headers";
import {
  deleteCall,
  getAiSettings,
  getCall,
  getViewer,
  renameWorkspace,
  saveAiSettings,
  saveFollowUp,
  setStepDone,
  updateCallFields,
} from "@/lib/data";
import { generateFollowUp } from "@/lib/analysis/analyze";
import { normalizeCallTypes, type AiSettings } from "@/lib/types";
import { toInternational } from "@/lib/phone";
import { isDemo, supabaseServer } from "@/lib/supabase/server";
import { connectOdoo, disconnectOdoo } from "@/lib/integrations/odoo";
import { disconnectCalendarAccount } from "@/lib/calendar";

async function viewerOrThrow() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  return v;
}
const assertAdmin = (role: string) => {
  if (role === "member") throw new Error("Réservé aux administrateurs");
};

export async function toggleStep(stepId: string, done: boolean, callId: string) {
  await viewerOrThrow();
  await setStepDone(stepId, done);
  revalidatePath(`/appels/${callId}`);
}

/** Changement manuel du type d'appel (Vente, Support client…). */
export async function setCallType(callId: string, type: string) {
  const v = await viewerOrThrow();
  const types = (await getAiSettings(v.workspace.id)).call_types;
  if (!types.includes(type)) throw new Error("Type d'appel inconnu");
  await updateCallFields(callId, { call_type: type });
  revalidatePath(`/appels/${callId}`);
  revalidatePath("/appels");
  revalidatePath("/analytics");
}

export async function removeCall(callId: string) {
  await viewerOrThrow();
  await deleteCall(callId);
  revalidatePath("/appels");
  redirect("/appels");
}

/** Correction manuelle d'une phrase du résumé (L'essentiel) ou du verdict. */
export async function correctSummary(callId: string, index: number, text: string) {
  await viewerOrThrow();
  const call = await getCall(callId);
  if (!call?.analysis) return;
  const analysis = structuredClone(call.analysis);
  if (index === -1) {
    analysis.verdict_reason = text;
    await updateCallFields(callId, { analysis, verdict_reason: text });
  } else {
    analysis.key_points[index] = text;
    await updateCallFields(callId, { analysis });
  }
  revalidatePath(`/appels/${callId}`);
}

export async function correctOutcome(callId: string, outcome: "won" | "lost" | "uncertain") {
  await viewerOrThrow();
  await updateCallFields(callId, { outcome });
  revalidatePath(`/appels/${callId}`);
  revalidatePath("/appels");
}

export async function prepareFollowUp(callId: string) {
  const v = await viewerOrThrow();
  const call = await getCall(callId);
  if (!call?.analysis || !call.transcript) throw new Error("Appel non analysé");
  if (!process.env.ANTHROPIC_API_KEY) {
    // Mode démo sans clé : kit construit à partir de l'analyse.
    const a = call.analysis;
    const first = a.prospect_name?.split(" ")[0] ?? "";
    await saveFollowUp(callId, {
      email_subject: `Suite à notre échange${a.prospect_company ? ` — ${a.prospect_company}` : ""}`,
      email_body: `Bonjour ${first},\n\nMerci pour notre échange. Pour récapituler :\n${a.key_points
        .slice(0, 3)
        .map((p) => `• ${p}`)
        .join("\n")}\n\nProchaines étapes de votre côté :\n${a.next_steps.prospect.map((p) => `• ${p}`).join("\n") || "• —"}\n\nBelle journée,\n${v.full_name}`,
      short_message: `Merci ${first} pour l'échange ! Je vous envoie le récap par email. ${a.next_steps.rep[0] ?? ""}`.trim(),
      promises: a.next_steps.rep,
    });
  } else {
    const kit = await generateFollowUp(call.transcript, call.analysis, await getAiSettings(v.workspace.id));
    await saveFollowUp(callId, kit);
  }
  revalidatePath(`/appels/${callId}`);
}

export async function saveAi(form: FormData) {
  const v = await viewerOrThrow();
  assertAdmin(v.role);
  const tags = (k: string) =>
    String(form.get(k) ?? "")
      .split(/[\n,]/)
      .map((s) => s.trim())
      .filter(Boolean);
  const str = (k: string) => (String(form.get(k) ?? "").trim() || null);
  const s: AiSettings = {
    analysis_language: (form.get("analysis_language") as AiSettings["analysis_language"]) ?? "fr",
    industry: str("industry"),
    offers: str("offers")?.slice(0, 600) ?? null,
    target_companies: tags("target_companies"),
    target_roles: tags("target_roles"),
    company_context: str("company_context"),
    glossary: str("glossary"),
    objection_taxonomy: tags("objection_taxonomy"),
    signal_taxonomy: tags("signal_taxonomy"),
    message_goals: tags("message_goals"),
    persona: str("persona"),
    call_types: normalizeCallTypes(tags("call_types")),
  };
  await saveAiSettings(v.workspace.id, s);
  revalidatePath("/reglages/ia");
}

export async function saveWorkspace(form: FormData) {
  const v = await viewerOrThrow();
  assertAdmin(v.role);
  await renameWorkspace(v.workspace.id, String(form.get("name") ?? "").trim() || v.workspace.name);
  revalidatePath("/", "layout");
}

export async function saveProfile(form: FormData) {
  const v = await viewerOrThrow();
  if (isDemo) return;
  const sb = await supabaseServer();
  await sb
    .from("profiles")
    .update({
      full_name: String(form.get("full_name") ?? "").trim(),
      ui_language: String(form.get("ui_language") ?? "auto"),
      analytics_consent: form.get("analytics_consent") === "on",
    })
    .eq("user_id", v.user_id);
  revalidatePath("/", "layout");
}

export async function switchWorkspace(id: string) {
  (await cookies()).set("ws", id, { path: "/", maxAge: 60 * 60 * 24 * 365 });
  revalidatePath("/", "layout");
}

export async function signOut() {
  if (!isDemo) await (await supabaseServer()).auth.signOut();
  redirect("/login");
}

export async function saveOdoo(_prev: { error?: string; ok?: boolean } | null, form: FormData) {
  const v = await viewerOrThrow();
  assertAdmin(v.role);
  if (isDemo) return { error: "Indisponible en mode démo." };
  const get = (k: string) => String(form.get(k) ?? "").trim();
  if (!get("url") || !get("db") || !get("login") || !get("apiKey")) return { error: "Tous les champs sont requis." };
  try {
    await connectOdoo(v.workspace.id, v.user_id, { url: get("url"), db: get("db"), login: get("login"), apiKey: get("apiKey") });
  } catch (e) {
    return { error: e instanceof Error ? e.message : "Connexion impossible" };
  }
  revalidatePath("/reglages/integrations");
  return { ok: true };
}

export async function removeOdoo() {
  const v = await viewerOrThrow();
  assertAdmin(v.role);
  await disconnectOdoo(v.workspace.id);
  revalidatePath("/reglages/integrations");
}

export async function disconnectCalendar(id: string) {
  const v = await viewerOrThrow();
  await disconnectCalendarAccount(v.user_id, id);
  revalidatePath("/agenda");
}

/** Numéro WhatsApp de l'utilisateur connecté (le sien uniquement). Vide = déconnecter. */
export async function saveWhatsapp(_prev: { ok?: boolean; error?: string } | null, form: FormData): Promise<{ ok?: boolean; error?: string }> {
  const v = await viewerOrThrow();
  if (isDemo) return { error: "Indisponible en mode démo." };
  const raw = String(form.get("number") ?? "").trim();
  let value: string | null = null;
  if (raw) {
    const intl = toInternational(raw, String(form.get("country") ?? "be"));
    if (!intl || intl.length < 8 || intl.length > 15) return { error: "Numéro invalide. Exemple : +32 470 12 34 56." };
    value = `+${intl}`;
  }
  const { error } = await (await supabaseServer()).from("profiles").update({ whatsapp_number: value }).eq("user_id", v.user_id);
  if (error) return { error: error.message };
  revalidatePath("/", "layout");
  return { ok: true };
}
