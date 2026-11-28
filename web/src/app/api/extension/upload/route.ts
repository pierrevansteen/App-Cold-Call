import { authExtension } from "@/lib/server/extension-auth";
import { errorResponse, ingestRecording } from "@/lib/server/ingest";

export const maxDuration = 300;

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

export async function POST(req: Request) {
  const auth = await authExtension(req);
  if (!auth) return new Response("Jeton invalide", { status: 401, headers: cors });
  try {
    const form = await req.formData();
    const file = form.get("audio");
    if (!(file instanceof File)) return new Response("Champ audio manquant", { status: 400, headers: cors });
    const res = await ingestRecording({
      ...auth,
      file,
      platform: String(form.get("platform") ?? "other"),
      title: form.get("title") as string | null,
      startedAt: form.get("started_at") as string | null,
    });
    return Response.json({ ...res, url: `${process.env.NEXT_PUBLIC_APP_URL}/appels/${res.id}` }, { headers: cors });
  } catch (e) {
    const r = errorResponse(e);
    return new Response(r.body, { status: r.status, headers: { ...cors, "content-type": "application/json" } });
  }
}
