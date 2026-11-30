import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { randomBytes } from "crypto";
import { getViewer } from "@/lib/data";
import { calendarAuthUrl, calendarConfigured, type Provider } from "@/lib/calendar";

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  if (provider !== "google" && provider !== "microsoft") return new Response("Inconnu", { status: 404 });
  const v = await getViewer();
  if (!v) return NextResponse.redirect(new URL("/login", req.url));
  if (!calendarConfigured(provider as Provider)) return NextResponse.redirect(new URL("/agenda?erreur=config", req.url));
  const state = randomBytes(16).toString("hex");
  (await cookies()).set("cal_state", `${provider}:${state}`, { httpOnly: true, maxAge: 600, path: "/", sameSite: "lax", secure: true });
  return NextResponse.redirect(calendarAuthUrl(provider as Provider, state));
}
