import { NextResponse } from "next/server";
import { getViewer } from "@/lib/data";
import { checkoutUrl } from "@/lib/integrations/stripe";

export async function POST() {
  const v = await getViewer();
  if (!v || v.role === "member") return new Response("Réservé aux administrateurs", { status: 403 });
  return NextResponse.redirect(await checkoutUrl(v.workspace.id, v.email), 303);
}
