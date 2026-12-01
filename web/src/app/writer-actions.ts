"use server";

import { getAiSettings, getViewer } from "@/lib/data";
import { isDemo, supabaseServer } from "@/lib/supabase/server";
import { draftMessage, type Channel, type Draft, type ProspectBrief } from "@/lib/prospects/writer";
import { INDUSTRY_LABEL, SIZE_LABEL, STATUS_BY_KEY, COUNTRY_LABEL } from "@/lib/prospects/taxonomy";
import { ROLE_BY_KEY } from "@/lib/prospects/roles";
import { MAPS_CATEGORIES } from "@/lib/prospects/maps/categories";

type Source = "recrutement" | "maps";
const NOTE_KIND: Record<string, string> = { signal: "Signal d'achat", objection: "Objection", comment: "Commentaire" };

/** Objectifs de message de l'espace (Réglages › IA). */
export async function getMessageGoals(): Promise<string[]> {
  const v = await getViewer();
  if (!v) return [];
  return (await getAiSettings(v.workspace.id)).message_goals ?? [];
}

/** Ce que l'IA sait du prospect : fiche, offres d'emploi (Recrutement), contact choisi et dernières notes. */
async function brief(source: Source, id: string, wsId: string, contactId?: string): Promise<ProspectBrief | null> {
  const sb = await supabaseServer();
  const { data: notes } = await sb
    .from("prospect_notes")
    .select("kind,label,comment,created_at")
    .eq("workspace_id", wsId)
    .eq("source", source)
    .eq("prospect_id", id)
    .order("created_at", { ascending: false })
    .limit(6);
  const noteList = (notes ?? []).map((n) => ({ kind: NOTE_KIND[n.kind] ?? n.kind, label: n.label, comment: n.comment, date: new Date(n.created_at).toLocaleDateString("fr-BE") }));

  if (source === "maps") {
    const { data: p } = await sb.from("maps_prospects").select("name,category,city,postcode,country,status").eq("id", id).eq("workspace_id", wsId).maybeSingle();
    if (!p) return null;
    return {
      company: p.name,
      kind: "maps",
      details: [p.category ? MAPS_CATEGORIES[p.category]?.label ?? p.category : null, [p.postcode, p.city].filter(Boolean).join(" ") || null, p.country ? COUNTRY_LABEL[p.country] ?? p.country : null].filter(Boolean) as string[],
      offers: [],
      contact: null,
      status: STATUS_BY_KEY[p.status]?.label ?? p.status,
      notes: noteList,
    };
  }

  const [{ data: c }, { data: offers }, { data: contact }] = await Promise.all([
    sb.from("prospect_companies").select("name,industry,industry_label,size,city,country,status").eq("id", id).eq("workspace_id", wsId).maybeSingle(),
    sb.from("job_offers").select("title,flugia_roles,approach").eq("company_id", id).order("published_at", { ascending: false, nullsFirst: false }).limit(3),
    contactId ? sb.from("prospect_contacts").select("full_name,job_title").eq("id", contactId).eq("company_id", id).maybeSingle() : Promise.resolve({ data: null }),
  ]);
  if (!c) return null;
  return {
    company: c.name,
    kind: "recrutement",
    details: [
      c.industry_label ?? (c.industry ? INDUSTRY_LABEL[c.industry] : null),
      c.size ? `taille ${SIZE_LABEL[c.size] ?? c.size}` : null,
      c.city,
      c.country ? COUNTRY_LABEL[c.country] ?? c.country : null,
    ].filter(Boolean) as string[],
    offers: (offers ?? []).map((o) => ({ title: o.title, roles: ((o.flugia_roles ?? []) as string[]).map((r) => ROLE_BY_KEY[r]?.label ?? r), approach: o.approach })),
    contact: contact ? { name: contact.full_name, jobTitle: contact.job_title } : null,
    status: STATUS_BY_KEY[c.status]?.label ?? c.status,
    notes: noteList,
  };
}

/** Rédige un e-mail ou un message WhatsApp pour le prospect, selon les objectifs choisis et la note du commercial. */
export async function generateProspectMessage(
  source: Source,
  prospectId: string,
  opts: { channel: Channel; goals: string[]; note: string; contactId?: string },
): Promise<{ draft?: Draft; error?: string }> {
  try {
    const v = await getViewer();
    if (!v) return { error: "Non connecté" };
    if (isDemo) return { error: "Indisponible en mode démo." };
    if (!process.env.ANTHROPIC_API_KEY) return { error: "La clé de l'IA n'est pas configurée sur le serveur." };
    const note = String(opts.note ?? "").slice(0, 1500);
    const goals = (opts.goals ?? []).map((g) => String(g).slice(0, 80)).slice(0, 6);
    if (!goals.length && !note.trim()) return { error: "Choisissez au moins un objectif ou écrivez une note." };
    const [settings, prospect] = await Promise.all([getAiSettings(v.workspace.id), brief(source, prospectId, v.workspace.id, opts.contactId)]);
    if (!prospect) return { error: "Prospect introuvable." };
    const draft = await draftMessage({
      channel: opts.channel === "whatsapp" ? "whatsapp" : "email",
      goals,
      note,
      sender: { name: v.full_name || v.email, company: v.workspace.name },
      settings,
      prospect,
    });
    return { draft };
  } catch (e) {
    console.error("generateProspectMessage", e);
    return { error: e instanceof Error ? e.message : "Rédaction impossible pour le moment." };
  }
}
