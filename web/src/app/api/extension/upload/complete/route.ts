import { authExtension } from "@/lib/server/extension-auth";
import { completeUpload, errorResponse } from "@/lib/server/ingest";

export const maxDuration = 300;

const cors = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};

export function OPTIONS() {
  return new Response(null, { headers: cors });
}

/** Étape 2 : le fichier est dans le stockage, on lance l'analyse. */
export async function POST(req: Request) {
  const auth = await authExtension(req);
  if (!auth) return Response.json({ error: "Jeton invalide" }, { status: 401, headers: cors });
  try {
    const { id } = await req.json();
    await completeUpload(String(id), auth.workspaceId);
    return Response.json({ id, url: `${process.env.NEXT_PUBLIC_APP_URL}/appels/${id}` }, { headers: cors });
  } catch (e) {
    const r = errorResponse(e);
    return new Response(r.body, { status: r.status, headers: { ...cors, "content-type": "application/json" } });
  }
}
