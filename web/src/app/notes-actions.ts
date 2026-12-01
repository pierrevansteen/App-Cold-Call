"use server";

import { revalidatePath } from "next/cache";
import { getAiSettings, getViewer } from "@/lib/data";
import { isDemo, supabaseServer } from "@/lib/supabase/server";
import { REQUIRED_FEEDBACK, STATUSES } from "@/lib/prospects/taxonomy";

export type ProspectSource = "recrutement" | "maps";
export type NoteKind = "signal" | "objection" | "comment";
export interface ProspectNote {
  id: string;
  kind: NoteKind;
  label: string | null;
  comment: string | null;
  status: string | null;
  created_at: string;
  author: string | null;
}
type Result = { ok?: boolean; error?: string } | null;

const TABLE: Record<ProspectSource, string> = { recrutement: "prospect_companies", maps: "maps_prospects" };

async function viewer() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  return v;
}

function revalidate(source: ProspectSource, id: string) {
  if (source === "maps") revalidatePath("/prospects-maps");
  else {
    revalidatePath("/prospects");
    revalidatePath(`/prospects/${id}`);
  }
  revalidatePath("/analytics");
}

/** Types proposés dans les formulaires : signaux d'achat et objections de l'espace (Réglages › IA). */
export async function getFeedbackOptions(): Promise<{ signals: string[]; objections: string[] }> {
  const v = await viewer();
  const s = await getAiSettings(v.workspace.id);
  return { signals: s.signal_taxonomy ?? [], objections: s.objection_taxonomy ?? [] };
}

export async function listProspectNotes(source: ProspectSource, prospectId: string): Promise<ProspectNote[]> {
  const v = await viewer();
  if (isDemo) return [];
  const sb = await supabaseServer();
  const { data } = await sb
    .from("prospect_notes")
    .select("id,kind,label,comment,status,created_at,created_by")
    .eq("workspace_id", v.workspace.id)
    .eq("source", source)
    .eq("prospect_id", prospectId)
    .order("created_at", { ascending: false })
    .limit(100);
  // Noms des auteurs : membres de l'espace (les fiches profil des autres ne sont pas lisibles directement)
  const { data: members } = await sb.rpc("workspace_members_with_email", { ws: v.workspace.id });
  const name = new Map(((members ?? []) as { user_id: string; full_name: string | null; email: string }[]).map((m) => [m.user_id, m.full_name || m.email]));
  return (data ?? []).map((n) => ({ id: n.id, kind: n.kind, label: n.label, comment: n.comment, status: n.status, created_at: n.created_at, author: n.created_by ? (name.get(n.created_by) ?? null) : null }));
}

async function insertNote(source: ProspectSource, prospectId: string, note: { kind: NoteKind; label?: string | null; comment?: string | null; status?: string | null }) {
  const v = await viewer();
  const label = note.label?.trim().slice(0, 120) || null;
  const comment = note.comment?.trim().slice(0, 2000) || null;
  if (note.kind !== "comment" && !label) return { error: note.kind === "signal" ? "Choisissez un type de signal d'achat." : "Choisissez un type d'objection." };
  if (note.kind === "comment" && !comment) return { error: "Écrivez un commentaire." };
  const { error } = await (await supabaseServer()).from("prospect_notes").insert({
    workspace_id: v.workspace.id,
    source,
    prospect_id: prospectId,
    kind: note.kind,
    label: note.kind === "comment" ? null : label,
    comment,
    status: note.status ?? null,
  });
  return error ? { error: error.message } : { ok: true };
}

/** Ajout manuel, à tout moment : un signal d'achat, une objection ou un simple commentaire. */
export async function addProspectNote(source: ProspectSource, prospectId: string, note: { kind: NoteKind; label?: string; comment?: string }): Promise<Result> {
  if (isDemo) return { error: "Indisponible en mode démo." };
  const r = await insertNote(source, prospectId, note);
  if (r.ok) revalidate(source, prospectId);
  return r;
}

/**
 * Changement de statut depuis le tableau, le Kanban ou la fiche.
 * Passage en « Démo » : signal d'achat obligatoire. Passage en « Perdu » : objection obligatoire. Commentaire toujours facultatif.
 */
export async function changeProspectStatus(
  source: ProspectSource,
  prospectId: string,
  status: string,
  feedback?: { label?: string; comment?: string },
): Promise<Result & { needs?: "signal" | "objection" }> {
  const v = await viewer();
  if (isDemo) return { error: "Indisponible en mode démo." };
  if (!STATUSES.some((s) => s.key === status)) return { error: "Statut inconnu." };
  const needs = REQUIRED_FEEDBACK[status];
  if (needs) {
    if (!feedback?.label?.trim()) return { error: needs === "signal" ? "Un signal d'achat est obligatoire pour passer en « Démo »." : "Une objection est obligatoire pour passer en « Perdu ».", needs };
    const r = await insertNote(source, prospectId, { kind: needs, label: feedback.label, comment: feedback.comment, status });
    if (r.error) return r;
  } else if (feedback?.comment?.trim()) {
    await insertNote(source, prospectId, { kind: "comment", comment: feedback.comment, status });
  }
  const { error } = await (await supabaseServer()).from(TABLE[source]).update({ status }).eq("id", prospectId).eq("workspace_id", v.workspace.id);
  if (error) return { error: error.message };
  revalidate(source, prospectId);
  return { ok: true };
}
