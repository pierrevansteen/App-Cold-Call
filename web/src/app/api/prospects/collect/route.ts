import { after } from "next/server";
import { getViewer } from "@/lib/data";
import { isDemo } from "@/lib/supabase/server";
import { collectWorkspace } from "@/lib/prospects/collect";

export const maxDuration = 300;

/** « Mettre à jour maintenant » : lance la collecte de l'espace en arrière-plan. */
export async function POST() {
  const v = await getViewer();
  if (!v) return Response.json({ error: "Non connecté" }, { status: 401 });
  if (isDemo) return Response.json({ error: "Indisponible en mode démo." }, { status: 400 });
  after(() => collectWorkspace(v.workspace.id).catch((e) => console.error("collectWorkspace", e)));
  return Response.json({ ok: true });
}
