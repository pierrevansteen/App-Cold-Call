import { getViewer } from "@/lib/data";
import { createUpload, errorResponse } from "@/lib/server/ingest";
import { isDemo } from "@/lib/supabase/server";

/** Import manuel, étape 1 : crée l'appel et renvoie l'URL d'envoi directe vers le stockage. */
export async function POST(req: Request) {
  if (isDemo) return Response.json({ error: "Import indisponible en mode démo." }, { status: 400 });
  const v = await getViewer();
  if (!v) return Response.json({ error: "Non connecté" }, { status: 401 });
  try {
    const body = await req.json();
    const res = await createUpload({
      workspaceId: v.workspace.id,
      userId: v.user_id,
      platform: "upload",
      ext: String(body.filename ?? "").split(".").pop(),
      title: body.title,
      prospectName: body.prospect,
      callType: body.callType || null,
    });
    return Response.json({ id: res.id, uploadUrl: res.uploadUrl });
  } catch (e) {
    return errorResponse(e);
  }
}
