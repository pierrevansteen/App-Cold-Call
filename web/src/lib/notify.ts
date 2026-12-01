import "server-only";
import { supabaseAdmin } from "./supabase/server";

/**
 * Avertit le propriétaire et les admins d'un espace (cloche de notifications).
 * Le même message n'est pas renvoyé plus d'une fois par 24 h, pour ne pas inonder la cloche
 * quand une source reste en panne plusieurs jours.
 */
export async function notifyWorkspace(workspaceId: string, message: string) {
  const db = supabaseAdmin();
  const { data: members } = await db.from("workspace_members").select("user_id").eq("workspace_id", workspaceId).in("role", ["owner", "admin"]);
  const since = new Date(Date.now() - 86_400_000).toISOString();
  for (const m of members ?? []) {
    const { count } = await db.from("notifications").select("id", { count: "exact", head: true }).eq("user_id", m.user_id).eq("message", message).gte("created_at", since);
    if (!count) await db.from("notifications").insert({ user_id: m.user_id, message });
  }
}
