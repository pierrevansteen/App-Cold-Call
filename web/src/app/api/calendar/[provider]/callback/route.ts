import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getViewer } from "@/lib/data";
import { connectCalendar, type Provider } from "@/lib/calendar";

export async function GET(req: Request, { params }: { params: Promise<{ provider: string }> }) {
  const { provider } = await params;
  const url = new URL(req.url);
  const store = await cookies();
  const [p, state] = (store.get("cal_state")?.value ?? "").split(":");
  const back = new URL("/agenda", url.origin);
  const v = await getViewer();
  if (!v || p !== provider || !state || url.searchParams.get("state") !== state || !url.searchParams.get("code")) {
    back.searchParams.set("erreur", url.searchParams.get("error") ?? "connexion");
    return NextResponse.redirect(back);
  }
  try {
    await connectCalendar(provider as Provider, v.user_id, url.searchParams.get("code")!);
    back.searchParams.set("ok", provider);
  } catch (e) {
    console.error("calendar", e);
    back.searchParams.set("erreur", "connexion");
  }
  store.delete("cal_state");
  return NextResponse.redirect(back);
}
