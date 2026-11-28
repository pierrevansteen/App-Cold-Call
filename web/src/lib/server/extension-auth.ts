import "server-only";
import { createHash, randomBytes } from "crypto";
import { supabaseAdmin } from "../supabase/server";

const hash = (t: string) => createHash("sha256").update(t).digest("hex");

export async function issueExtensionToken(userId: string, workspaceId: string) {
  const token = `flg_${randomBytes(32).toString("hex")}`;
  await supabaseAdmin().from("extension_tokens").insert({ token_hash: hash(token), user_id: userId, workspace_id: workspaceId });
  return token;
}

export async function authExtension(req: Request): Promise<{ userId: string; workspaceId: string } | null> {
  const token = req.headers.get("authorization")?.replace(/^Bearer\s+/i, "");
  if (!token?.startsWith("flg_")) return null;
  const db = supabaseAdmin();
  const { data } = await db.from("extension_tokens").select("user_id,workspace_id").eq("token_hash", hash(token)).single();
  if (!data) return null;
  await db.from("extension_tokens").update({ last_used_at: new Date().toISOString() }).eq("token_hash", hash(token));
  return { userId: data.user_id, workspaceId: data.workspace_id };
}
