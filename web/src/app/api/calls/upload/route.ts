import { getViewer } from "@/lib/data";
import { errorResponse, ingestRecording } from "@/lib/server/ingest";
import { isDemo } from "@/lib/supabase/server";

export const maxDuration = 300;

/** Import manuel d'un enregistrement depuis l'app web. */
export async function POST(req: Request) {
  if (isDemo) return Response.json({ error: "Import indisponible en mode démo." }, { status: 400 });
  const v = await getViewer();
  if (!v) return new Response("Non connecté", { status: 401 });
  try {
    const form = await req.formData();
    const file = form.get("audio");
    if (!(file instanceof File)) return Response.json({ error: "Fichier manquant" }, { status: 400 });
    const res = await ingestRecording({
      workspaceId: v.workspace.id,
      userId: v.user_id,
      file,
      platform: "upload",
      title: form.get("title") as string | null,
      prospectName: form.get("prospect") as string | null,
    });
    return Response.json(res);
  } catch (e) {
    return errorResponse(e);
  }
}
