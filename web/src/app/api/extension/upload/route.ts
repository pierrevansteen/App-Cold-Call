import { authExtension } from "@/lib/server/extension-auth";
import { createUpload, errorResponse, refreshUploadUrl } from "@/lib/server/ingest";

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, GET, OPTIONS",
};

export function OPTIONS() {
  return new Response(null, { headers: cors });
}

/** Vérifie le jeton (utilisé par la popup de l'extension). */
export async function GET(req: Request) {
  const auth = await authExtension(req);
  return Response.json({ ok: !!auth }, { status: auth ? 200 : 401, headers: cors });
}

/** Au démarrage : crée l'appel et renvoie l'URL d'envoi. Avec { id } : renvoie une URL fraîche pour cet appel. */
export async function POST(req: Request) {
  const auth = await authExtension(req);
  if (!auth) return Response.json({ error: "Jeton invalide. Reconnectez l'extension." }, { status: 401, headers: cors });
  try {
    const body = await req.json().catch(() => ({}));
    if (body.id) return Response.json(await refreshUploadUrl(String(body.id), auth.workspaceId), { headers: cors });
    const res = await createUpload({ ...auth, platform: String(body.platform ?? "other"), title: body.title, startedAt: body.started_at, ext: "webm" });
    return Response.json({ id: res.id, uploadUrl: res.uploadUrl }, { headers: cors });
  } catch (e) {
    const r = errorResponse(e);
    return new Response(r.body, { status: r.status, headers: { ...cors, "content-type": "application/json" } });
  }
}
