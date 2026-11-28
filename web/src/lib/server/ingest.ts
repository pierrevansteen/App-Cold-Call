import "server-only";
import { after } from "next/server";
import { supabaseAdmin } from "../supabase/server";
import { canRecord } from "../integrations/stripe";
import { processCall } from "../pipeline";

const MAX_BYTES = 500 * 1024 * 1024;

/** Enregistre un fichier audio comme nouvel appel puis lance l'analyse en arrière-plan. */
export async function ingestRecording(opts: {
  workspaceId: string;
  userId: string;
  file: File;
  platform: string;
  title?: string | null;
  prospectName?: string | null;
  startedAt?: string | null;
}) {
  if (opts.file.size > MAX_BYTES) throw new Response("Fichier trop volumineux (500 Mo max).", { status: 413 });
  const quota = await canRecord(opts.workspaceId);
  if (!quota.ok) throw new Response("Vos appels offerts sont épuisés. Passez à l'abonnement pour continuer.", { status: 402 });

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
      status: "uploaded",
    })
    .select("id")
    .single();
  if (error || !call) throw new Error(error?.message ?? "Création de l'appel impossible");

  const ext = (opts.file.name.split(".").pop() || "webm").toLowerCase();
  const path = `${opts.workspaceId}/${call.id}.${ext}`;
  const up = await db.storage.from("recordings").upload(path, opts.file, { contentType: opts.file.type || "audio/webm" });
  if (up.error) {
    await db.from("calls").update({ status: "failed", error: up.error.message }).eq("id", call.id);
    throw new Error(up.error.message);
  }
  await db.from("calls").update({ audio_path: path }).eq("id", call.id);

  after(() => processCall(call.id).catch((e) => console.error("processCall", call.id, e)));
  return { id: call.id as string, quota };
}

export function errorResponse(e: unknown) {
  if (e instanceof Response) return e;
  return Response.json({ error: e instanceof Error ? e.message : String(e) }, { status: 500 });
}
