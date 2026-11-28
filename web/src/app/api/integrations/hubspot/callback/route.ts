import { NextResponse } from "next/server";
import { cookies } from "next/headers";
import { getViewer } from "@/lib/data";
import { hubspotExchangeCode } from "@/lib/integrations/hubspot";

export async function GET(req: Request) {
  const url = new URL(req.url);
  const store = await cookies();
  const [state, ws] = (store.get("hs_state")?.value ?? "").split(":");
  const v = await getViewer();
  const back = new URL("/reglages/integrations", url.origin);
  if (!v || !state || url.searchParams.get("state") !== state || v.workspace.id !== ws) {
    back.searchParams.set("erreur", "hubspot");
    return NextResponse.redirect(back);
  }
  await hubspotExchangeCode(ws, v.user_id, url.searchParams.get("code")!);
  store.delete("hs_state");
  back.searchParams.set("ok", "hubspot");
  return NextResponse.redirect(back);
}
