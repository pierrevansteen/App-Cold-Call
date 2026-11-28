import { getViewer } from "@/lib/data";
import { issueExtensionToken } from "@/lib/server/extension-auth";
import { isDemo } from "@/lib/supabase/server";

/** Appelé par la page /extension/connect (session web) pour délivrer un jeton à l'extension. */
export async function POST() {
  if (isDemo) return Response.json({ token: "flg_demo", workspace: "FLUGIA" });
  const v = await getViewer();
  if (!v) return new Response("Non connecté", { status: 401 });
  const token = await issueExtensionToken(v.user_id, v.workspace.id);
  return Response.json({ token, workspace: v.workspace.name, user: v.full_name });
}
