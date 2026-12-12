"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { testApifyToken } from "@/lib/prospects/facebook/apify";
import { advanceImport } from "@/lib/prospects/facebook/pipeline";
import { normalizePostUrl } from "@/lib/prospects/facebook/parse";

type Result = { ok?: boolean; error?: string; message?: string; id?: string } | null;
const msg = (e: unknown) => (e instanceof Error ? e.message : String(e));
const PATH = "/prospects-facebook";
const COUNTRIES = new Set(["be", "fr", "ch", "lu", "ma"]);

async function member() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  if (isDemo) throw new Error("Indisponible en mode démo.");
  return v;
}

async function admin() {
  const v = await member();
  if (v.role === "member") throw new Error("Réservé aux administrateurs.");
  return v;
}

/** Fait avancer l'import après la réponse (jusqu'à ~4 min 40) ; « Reprendre » relance la suite si besoin. */
function runInBackground(id: string) {
  after(() => advanceImport(id, Date.now() + 280_000));
}

// ───────────── Réglages › Intégrations : Apify ─────────────

export async function saveApifyToken(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    const token = String(form.get("api_key") ?? "").trim();
    if (token.length < 20) return { error: "Jeton API requis." };
    const message = await testApifyToken(token);
    await supabaseAdmin()
      .from("integrations")
      .upsert({ workspace_id: v.workspace.id, provider: "apify", access_token: token, account_label: "Apify", connected_by: v.user_id, config: { testedAt: new Date().toISOString() } });
    revalidatePath("/reglages/integrations");
    revalidatePath(PATH);
    return { ok: true, message };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function removeApifyToken() {
  const v = await admin();
  await supabaseAdmin().from("integrations").delete().eq("workspace_id", v.workspace.id).eq("provider", "apify");
  revalidatePath("/reglages/integrations");
  revalidatePath(PATH);
}

// ───────────── Imports ─────────────

/** Nouvel import : URL d'un post public, sujet et lien facultatifs, pays des recherches. */
export async function startFacebookImport(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await member();
    const postUrl = normalizePostUrl(String(form.get("post_url") ?? ""));
    if (!postUrl) return { error: "Collez l'adresse d'un post Facebook (facebook.com/… ou lien de partage)." };
    const topic = String(form.get("topic") ?? "").trim().slice(0, 300) || null;
    const link = String(form.get("share_link") ?? "").trim().slice(0, 500) || null;
    if (link && !/^https?:\/\/[^\s]+\.[^\s]+$/i.test(link)) return { error: "Le lien à partager doit commencer par https://" };
    const country = String(form.get("country") ?? "be");
    const sb = await supabaseServer();
    const { data: integ } = await supabaseAdmin().from("integrations").select("provider").eq("workspace_id", v.workspace.id).eq("provider", "apify").maybeSingle();
    if (!integ) return { error: "Connectez d'abord Apify dans Réglages › Intégrations." };
    const { data, error } = await sb
      .from("fb_imports")
      .insert({ workspace_id: v.workspace.id, post_url: postUrl, topic, share_link: link, country: COUNTRIES.has(country) ? country : "be", sender_name: v.full_name || null, created_by: v.user_id })
      .select("id")
      .single();
    if (error || !data) return { error: error?.message ?? "Création impossible." };
    runInBackground(data.id);
    revalidatePath(PATH);
    return { ok: true, id: data.id };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Relance la suite d'un import (étape en cours ou après une erreur). */
export async function resumeFacebookImport(id: string): Promise<Result> {
  try {
    await member();
    const sb = await supabaseServer();
    const { data } = await sb.from("fb_imports").select("id,status").eq("id", id).maybeSingle(); // RLS : import de l'espace
    if (!data) return { error: "Import introuvable." };
    if (data.status === "termine") return { ok: true };
    runInBackground(id);
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

export async function deleteFacebookImport(id: string) {
  await member();
  const sb = await supabaseServer();
  await sb.from("fb_imports").delete().eq("id", id);
  revalidatePath(PATH);
}

// ───────────── Entreprises trouvées ─────────────

export async function saveLeadDraft(id: string, draft: { subject: string; body: string; linkedin_note: string }): Promise<Result> {
  try {
    await member();
    const sb = await supabaseServer();
    const { error } = await sb
      .from("fb_leads")
      .update({ draft_subject: String(draft.subject).slice(0, 200), draft_body: String(draft.body).slice(0, 5000), linkedin_note: String(draft.linkedin_note).slice(0, 300) })
      .eq("id", id);
    return error ? { error: error.message } : { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}

/** Le commercial a envoyé le message (e-mail, LinkedIn ou formulaire du site), ou écarte l'entreprise. */
export async function setLeadStatus(id: string, status: "a_valider" | "envoye" | "ecarte", channel?: "email" | "linkedin" | "site"): Promise<Result> {
  try {
    await member();
    if (!["a_valider", "envoye", "ecarte"].includes(status)) return { error: "Statut inconnu." };
    const sb = await supabaseServer();
    const sent = status === "envoye";
    const { error } = await sb
      .from("fb_leads")
      .update({ status, sent_channel: sent ? channel ?? null : null, sent_at: sent ? new Date().toISOString() : null })
      .eq("id", id);
    if (error) return { error: error.message };
    // Entreprise écartée avant d'avoir son message, puis remise à valider : on rédige le message manquant
    if (status === "a_valider") {
      const { data: lead } = await sb.from("fb_leads").select("import_id,draft_body").eq("id", id).maybeSingle();
      if (lead && !lead.draft_body) {
        await sb.from("fb_imports").update({ status: "redaction" }).eq("id", lead.import_id).eq("status", "termine");
        runInBackground(lead.import_id);
      }
    }
    revalidatePath(PATH);
    return { ok: true };
  } catch (e) {
    return { error: msg(e) };
  }
}
