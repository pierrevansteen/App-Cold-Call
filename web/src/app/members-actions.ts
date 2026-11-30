"use server";

import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin } from "@/lib/supabase/server";

type Result = { ok?: boolean; error?: string } | null;

const MIN_PASSWORD = 8;

/** Seul le propriétaire de l'espace gère les utilisateurs et leurs mots de passe. */
async function ownerOrError() {
  const v = await getViewer();
  if (!v) return { error: "Non connecté" } as const;
  if (v.role !== "owner") return { error: "Réservé au propriétaire de l'espace." } as const;
  if (isDemo) return { error: "Indisponible en mode démo." } as const;
  return { v } as const;
}

async function memberRole(wsId: string, userId: string) {
  const { data } = await supabaseAdmin().from("workspace_members").select("role").eq("workspace_id", wsId).eq("user_id", userId).maybeSingle();
  return (data?.role as string | undefined) ?? null;
}

const passwordError = (p: string) => (p.length < MIN_PASSWORD ? `Le mot de passe doit faire au moins ${MIN_PASSWORD} caractères.` : null);

/** Crée un compte (email + mot de passe) directement rattaché à l'espace du propriétaire. */
export async function addUser(_prev: Result, form: FormData): Promise<Result> {
  const o = await ownerOrError();
  if ("error" in o) return { error: o.error };
  const fullName = String(form.get("full_name") ?? "").trim();
  const email = String(form.get("email") ?? "").trim().toLowerCase();
  const password = String(form.get("password") ?? "");
  const role = form.get("role") === "admin" ? "admin" : "member";
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) return { error: "Adresse email invalide." };
  const pe = passwordError(password);
  if (pe) return { error: pe };

  const { error } = await supabaseAdmin().auth.admin.createUser({
    email,
    password,
    email_confirm: true,
    user_metadata: { full_name: fullName || email.split("@")[0] },
    // Lu par le trigger handle_new_user : rejoint cet espace au lieu d'en créer un.
    app_metadata: { workspace_id: o.v.workspace.id, role },
  });
  if (error) {
    const exists = error.code === "email_exists" || /already|registered/i.test(error.message);
    return { error: exists ? "Cette adresse email a déjà un compte FLUGIA." : error.message };
  }
  revalidatePath("/reglages/membres");
  return { ok: true };
}

/** Le propriétaire définit le mot de passe d'un utilisateur de l'espace (ou le sien). */
export async function setUserPassword(userId: string, _prev: Result, form: FormData): Promise<Result> {
  const o = await ownerOrError();
  if ("error" in o) return { error: o.error };
  const password = String(form.get("password") ?? "");
  const pe = passwordError(password);
  if (pe) return { error: pe };
  if (!(await memberRole(o.v.workspace.id, userId))) return { error: "Utilisateur introuvable dans cet espace." };

  const admin = supabaseAdmin();
  // Autorisation à usage unique, consommée par le trigger guard_password_change.
  const { error: ge } = await admin.from("password_change_grants").upsert({ user_id: userId, expires_at: new Date(Date.now() + 120_000).toISOString() });
  if (ge) return { error: ge.message };
  const { error } = await admin.auth.admin.updateUserById(userId, { password });
  if (error) {
    await admin.from("password_change_grants").delete().eq("user_id", userId);
    return { error: error.message };
  }
  return { ok: true };
}

/** Retire un utilisateur de l'espace. Le propriétaire ne peut jamais être retiré. */
export async function removeUser(userId: string): Promise<Result> {
  const o = await ownerOrError();
  if ("error" in o) return { error: o.error };
  const role = await memberRole(o.v.workspace.id, userId);
  if (!role) return { error: "Utilisateur introuvable dans cet espace." };
  if (role === "owner") return { error: "Le propriétaire de l'espace ne peut pas être retiré." };

  const admin = supabaseAdmin();
  await admin.from("workspace_members").delete().eq("workspace_id", o.v.workspace.id).eq("user_id", userId);
  // Compte sans autre espace : on le supprime pour couper l'accès et libérer l'adresse email.
  const { count } = await admin.from("workspace_members").select("user_id", { count: "exact", head: true }).eq("user_id", userId);
  if (!count) await admin.auth.admin.deleteUser(userId);
  revalidatePath("/reglages/membres");
  return { ok: true };
}
