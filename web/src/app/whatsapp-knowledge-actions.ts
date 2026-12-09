"use server";

import { after } from "next/server";
import { revalidatePath } from "next/cache";
import { getViewer } from "@/lib/data";
import { isDemo, supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { extractFileText, MAX_FILE_BYTES, normalizeSiteUrl, syncSiteSource } from "@/lib/whatsapp/agent/sources";
import { splitText } from "@/lib/whatsapp/agent/extract";

type Result = { ok?: boolean; error?: string; message?: string } | null;

async function admin() {
  const v = await getViewer();
  if (!v) throw new Error("Non connecté");
  if (v.role === "member") throw new Error("Réservé aux administrateurs.");
  return v;
}

const refresh = () => {
  revalidatePath("/whatsapp/connaissances");
};

async function numberOf(form: FormData, wsId: string): Promise<string | null> {
  const id = String(form.get("number_id") ?? "");
  if (!id) return null;
  const { data } = await (await supabaseServer()).from("wa_numbers").select("id").eq("id", id).eq("workspace_id", wsId).maybeSingle();
  return data?.id ?? null;
}

/** Ajoute un site internet : ses pages sont lues en arrière-plan (jusqu'à 40), puis relues chaque semaine. */
export async function addKnowledgeSite(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const url = normalizeSiteUrl(String(form.get("url") ?? ""));
    if (!url) return { error: "Adresse invalide. Exemple : https://flugia.com" };
    const sb = await supabaseServer();
    const name = new URL(url).hostname.replace(/^www\./, "");
    const { data: dup } = await sb.from("wa_knowledge_sources").select("id").eq("workspace_id", v.workspace.id).eq("kind", "site").eq("name", name).maybeSingle();
    if (dup) return { error: `${name} est déjà dans la base : utilisez « Relire le site ».` };
    const { data, error } = await sb
      .from("wa_knowledge_sources")
      .insert({ workspace_id: v.workspace.id, number_id: await numberOf(form, v.workspace.id), kind: "site", url, name, created_by: v.user_id })
      .select("id")
      .single();
    if (error) return { error: error.message };
    after(() => syncSiteSource(supabaseAdmin(), data.id).then(() => undefined, (e) => console.error("syncSiteSource", e)));
    refresh();
    return { ok: true, message: `Lecture de ${name} en cours (une à deux minutes). Rechargez la page pour voir les pages trouvées.` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function resyncKnowledgeSite(id: string): Promise<Result> {
  try {
    const v = await admin();
    const { data } = await (await supabaseServer()).from("wa_knowledge_sources").select("id").eq("id", id).eq("workspace_id", v.workspace.id).eq("kind", "site").maybeSingle();
    if (!data) return { error: "Site introuvable." };
    await supabaseAdmin().from("wa_knowledge_sources").update({ status: "pending" }).eq("id", id);
    after(() => syncSiteSource(supabaseAdmin(), id).then(() => undefined, (e) => console.error("syncSiteSource", e)));
    refresh();
    return { ok: true, message: "Relecture en cours." };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

/** Ajoute un ou plusieurs documents (PDF, Word, texte…) : leur texte est extrait tout de suite. */
export async function uploadKnowledgeFiles(_prev: Result, form: FormData): Promise<Result> {
  try {
    const v = await admin();
    if (isDemo) return { error: "Indisponible en mode démo." };
    const files = form.getAll("files").filter((f): f is File => f instanceof File && f.size > 0);
    if (!files.length) return { error: "Choisissez au moins un document." };
    const numberId = await numberOf(form, v.workspace.id);
    const sb = await supabaseServer();
    const done: string[] = [];
    const failed: string[] = [];
    for (const f of files.slice(0, 10)) {
      if (f.size > MAX_FILE_BYTES) {
        failed.push(`${f.name} (plus de 4 Mo)`);
        continue;
      }
      let text: string;
      try {
        text = await extractFileText(f.name, await f.arrayBuffer());
      } catch (e) {
        failed.push(`${f.name} (${e instanceof Error ? e.message : "illisible"})`);
        continue;
      }
      if (text.length < 30) {
        failed.push(`${f.name} (aucun texte : document scanné ? Exportez-le en PDF texte ou collez le texte)`);
        continue;
      }
      const { data: src, error } = await sb
        .from("wa_knowledge_sources")
        .insert({ workspace_id: v.workspace.id, number_id: numberId, kind: "fichier", name: f.name.slice(0, 200), status: "ready", pages: 1, chars: text.length, last_synced_at: new Date().toISOString(), created_by: v.user_id })
        .select("id")
        .single();
      if (error) {
        failed.push(`${f.name} (${error.message})`);
        continue;
      }
      const parts = splitText(text);
      const title = f.name.replace(/\.[^.]+$/, "").slice(0, 100);
      const { error: e2 } = await sb.from("wa_knowledge").insert(
        parts.map((content, i) => ({ workspace_id: v.workspace.id, number_id: numberId, source_id: src.id, title: parts.length > 1 ? `${title} (partie ${i + 1})` : title, content, updated_by: v.user_id })),
      );
      if (e2) {
        await sb.from("wa_knowledge_sources").delete().eq("id", src.id);
        failed.push(`${f.name} (${e2.message})`);
      } else done.push(f.name);
    }
    refresh();
    if (!done.length) return { error: `Aucun document ajouté : ${failed.join(" · ")}` };
    return { ok: true, message: `${done.length} document${done.length > 1 ? "s" : ""} ajouté${done.length > 1 ? "s" : ""}.${failed.length ? ` Non ajoutés : ${failed.join(" · ")}` : ""}` };
  } catch (e) {
    return { error: e instanceof Error ? e.message : String(e) };
  }
}

export async function deleteKnowledgeSource(id: string): Promise<Result> {
  const v = await admin();
  const { error } = await (await supabaseServer()).from("wa_knowledge_sources").delete().eq("id", id).eq("workspace_id", v.workspace.id);
  refresh();
  return error ? { error: error.message } : { ok: true };
}
