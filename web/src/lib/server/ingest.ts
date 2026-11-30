import "server-only";
import { after } from "next/server";
import { supabaseAdmin } from "../supabase/server";
import { canRecord } from "../integrations/stripe";
import { processCall } from "../pipeline";

/**
 * Envoi en deux temps, pour contourner la limite de 4,5 Mo des fonctions Vercel :
 * 1. createUpload : crée l'appel et renvoie une URL d'envoi signée vers Supabase Storage ;
 * 2. le navigateur / l'extension envoie le fichier directement à Supabase ;
 * 3. completeUpload : vérifie le fichier et lance l'analyse en arrière-plan.
 */
export async function createUpload(opts: {
  workspaceId: string;
  userId: string;
  platform: string;
  ext?: string | null;
  title?: string | null;
  prospectName?: string | null;
  startedAt?: string | null;
  callType?: string | null;
}) {
  const quota = await canRecord(opts.workspaceId);
  if (!quota.ok) throw new Response(JSON.stringify({ error: "Vos appels offerts sont épuisés. Passez à l'abonnement pour continuer." }), { status: 402 });

  const db = supabaseAdmin();
  const { data: call, error } = await db
    .from("calls")
    .insert({
      workspace_id: opts.workspaceId,
      owner_id: opts.userId,
      title: opts.title || "Appel",
      prospect_name: opts.prospectName || null,
      platform: ["meet", "teams", "zoom", "upload"].includes(opts.platform) ? opts.platform : "other",
      started_at: opts.startedAt || new Date().toISOString(),
      call_type: opts.callType ? String(opts.callType).slice(0, 40) : null,
      status: "recording",
    })
    .select("id")
    .single();
  if (error || !call) throw new Error(error?.message ?? "Création de l'appel impossible");

  const ext = (opts.ext || "webm").toLowerCase().replace(/[^a-z0-9]/g, "").slice(0, 5) || "webm";
  const path = `${opts.workspaceId}/${call.id}.${ext}`;
  const { data: signed, error: sErr } = await db.storage.from("recordings").createSignedUploadUrl(path);
  if (sErr || !signed) throw new Error(sErr?.message ?? "URL d'envoi indisponible");
  await db.from("calls").update({ audio_path: path }).eq("id", call.id);
  return { id: call.id as string, uploadUrl: signed.signedUrl, path, quota };
}

/** Nouvelle URL d'envoi pour un appel existant (l'URL signée expire après 2 h). */
export async function refreshUploadUrl(callId: string, workspaceId: string) {
  const db = supabaseAdmin();
  const { data: call } = await db.from("calls").select("id,workspace_id,audio_path").eq("id", callId).single();
  if (!call || call.workspace_id !== workspaceId || !call.audio_path)
    throw new Response(JSON.stringify({ error: "Appel introuvable" }), { status: 404 });
  const { data: signed, error } = await db.storage.from("recordings").createSignedUploadUrl(call.audio_path, { upsert: true });
  if (error || !signed) throw new Error(error?.message ?? "URL d'envoi indisponible");
  return { id: callId, uploadUrl: signed.signedUrl };
}

export async function completeUpload(callId: string, workspaceId: string) {
  const db = supabaseAdmin();
  const { data: call } = await db.from("calls").select("id,workspace_id,audio_path,status").eq("id", callId).single();
  if (!call || call.workspace_id !== workspaceId) throw new Response(JSON.stringify({ error: "Appel introuvable" }), { status: 404 });
  const [folder, file] = String(call.audio_path).split("/");
  const { data: list } = await db.storage.from("recordings").list(folder, { search: file });
  if (!list?.some((f) => f.name === file)) throw new Response(JSON.stringify({ error: "Fichier non reçu" }), { status: 400 });
  await db.from("calls").update({ status: "uploaded" }).eq("id", callId);
  after(() => processCall(callId).catch((e) => console.error("processCall", callId, e)));
  return { id: callId };
}

export function errorResponse(e: unknown) {
  if (e instanceof Response) return e;
  return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
}
