import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { getViewer } from "@/lib/data";
import { hubspotAuthUrl } from "@/lib/integrations/hubspot";

export async function GET() {
  const v = await getViewer();
  if (!v || v.role === "member") return new Response("Réservé aux administrateurs", { status: 403 });
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("hs_state", `${state}:${v.workspace.id}`, { httpOnly: true, maxAge: 600, path: "/" });
  return NextResponse.redirect(hubspotAuthUrl(state));
}
