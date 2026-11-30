import "server-only";
import { supabaseAdmin } from "./supabase/server";
import { transcribe } from "./analysis/transcribe";
import { analyzeCall } from "./analysis/analyze";
import { duration, talkRatio } from "./analysis/derive";
import { DEFAULT_AI_SETTINGS, SALES_CALL_TYPE, normalizeCallTypes, type AiSettings } from "./types";
import { syncCallToHubspot } from "./integrations/hubspot";
import { syncCallToOdoo } from "./integrations/odoo";

/**
 * Traite un appel enregistré : transcription → analyse IA → enregistrement des résultats
 * → notification → synchro CRM. Idempotent : peut être relancé sur un appel en échec.
 */
export async function processCall(callId: string) {
  const db = supabaseAdmin();
  const { data: call, error } = await db.from("calls").select("*").eq("id", callId).single();
  if (error || !call) throw new Error(`Appel introuvable : ${callId}`);

  const setStatus = (status: string, extra: Record<string, unknown> = {}) =>
    db.from("calls").update({ status, ...extra }).eq("id", callId);

  try {
    const { data: ai } = await db.from("ai_settings").select("*").eq("workspace_id", call.workspace_id).single();
    const settings: AiSettings = { ...DEFAULT_AI_SETTINGS, ...(ai ?? {}) };

    // 1. Transcription
    await setStatus("transcribing", { error: null });
    const { data: signed, error: sErr } = await db.storage.from("recordings").createSignedUrl(call.audio_path, 3600);
    if (sErr || !signed) throw new Error(`Enregistrement illisible : ${sErr?.message}`);
    const segments = await transcribe({ url: signed.signedUrl }, "audio/webm", settings.analysis_language);
    if (segments.length < 4) throw new Error("Appel trop court ou inaudible pour être analysé.");

    // 2. Analyse
    await setStatus("analyzing", { transcript: segments, duration_sec: duration(segments), talk_ratio_rep: talkRatio(segments) });
    settings.call_types = normalizeCallTypes(settings.call_types);
    const a = await analyzeCall(segments, settings, call.call_type);
    // Type choisi par l'utilisateur prioritaire ; sinon détection IA, ramenée à la liste de l'espace.
    const detected = settings.call_types.find((t) => t.toLowerCase() === String(a.call_type ?? "").trim().toLowerCase());
    const callType = call.call_type ?? detected ?? (settings.call_types.includes("Autre") ? "Autre" : SALES_CALL_TYPE);

    // 3. Résultats
    await db.from("call_moments").delete().eq("call_id", callId);
    await db.from("next_steps").delete().eq("call_id", callId);
    await db.from("call_moments").insert(
      a.moments.map((m) => ({
        call_id: callId,
        workspace_id: call.workspace_id,
        kind: m.kind,
        category: m.category,
        at_sec: m.at_sec,
        handled: m.handled,
        prospect_quote: m.prospect_quote ?? null,
        rep_quote: m.rep_quote ?? null,
        suggestion: a.coaching.find((k) => k.category === m.category)?.try_phrase ?? null,
      })),
    );
    const steps = [
      ...a.next_steps.rep.map((text) => ({ side: "rep", text })),
      ...a.next_steps.prospect.map((text) => ({ side: "prospect", text })),
    ].map((s, i) => ({ ...s, call_id: callId, position: i }));
    if (steps.length) await db.from("next_steps").insert(steps);

    await setStatus("ready", {
      analysis: a,
      title: call.title === "Appel" ? a.title : call.title,
      prospect_name: call.prospect_name ?? a.prospect_name,
      prospect_company: call.prospect_company ?? a.prospect_company,
      call_type: callType,
      outcome: a.outcome,
      verdict: a.verdict,
      verdict_reason: a.verdict_reason,
    });

    if (call.owner_id)
      await db.from("notifications").insert({
        user_id: call.owner_id,
        call_id: callId,
        message: `L'analyse de « ${a.title} » est prête.`,
      });

    // 4. CRM (best effort)
    await syncCallToHubspot(callId).catch((e) => console.error("HubSpot", e));
    await syncCallToOdoo(callId).catch((e) => console.error("Odoo", e));
  } catch (e) {
    const msg = e instanceof Error ? e.message : String(e);
    await setStatus("failed", { error: msg });
    if (call.owner_id)
      await db.from("notifications").insert({ user_id: call.owner_id, call_id: callId, message: `L'analyse a échoué : ${msg}` });
    throw e;
  }
}
