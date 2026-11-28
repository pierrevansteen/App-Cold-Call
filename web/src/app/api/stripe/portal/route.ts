import { NextResponse } from "next/server";
import { getViewer } from "@/lib/data";
import { portalUrl } from "@/lib/integrations/stripe";

export async function POST(req: Request) {
  const v = await getViewer();
  if (!v || v.role === "member") return new Response("Réservé aux administrateurs", { status: 403 });
  const url = await portalUrl(v.workspace.id);
  return NextResponse.redirect(url ?? new URL("/reglages/facturation", req.url), 303);
}
