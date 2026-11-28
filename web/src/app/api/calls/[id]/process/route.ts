import { after } from "next/server";
import { getCall } from "@/lib/data";
import { processCall } from "@/lib/pipeline";

export const maxDuration = 300;

/** Relance l'analyse d'un appel (après un échec ou un changement du contexte IA). */
export async function POST(_: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const call = await getCall(id); // vérifie l'accès via RLS
  if (!call || call.is_example) return new Response("Introuvable", { status: 404 });
  after(() => processCall(id).catch((e) => console.error(e)));
  return Response.json({ ok: true });
}
