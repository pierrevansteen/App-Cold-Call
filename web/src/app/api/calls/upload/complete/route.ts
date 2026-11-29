import { getViewer } from "@/lib/data";
import { completeUpload, errorResponse } from "@/lib/server/ingest";

export const maxDuration = 300;

/** Import manuel, étape 2 : lance l'analyse. */
export async function POST(req: Request) {
  const v = await getViewer();
  if (!v) return Response.json({ error: "Non connecté" }, { status: 401 });
  try {
    const { id } = await req.json();
    return Response.json(await completeUpload(String(id), v.workspace.id));
  } catch (e) {
    return errorResponse(e);
  }
}
