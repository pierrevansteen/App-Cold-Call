import { NextResponse } from "next/server";
import { getViewer } from "@/lib/data";
import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { toInternational } from "@/lib/phone";
import { getOrCreateConversation, type WaNumber } from "@/lib/whatsapp/server";

export const dynamic = "force-dynamic";

/**
 * Bouton « Message » d'un prospect : ouvre (ou crée) la conversation WhatsApp Business avec lui, rattachée à sa fiche.
 * /whatsapp/ouvrir?source=maps|recrutement&id=<prospect>&contact=<contact>&tel=<numéro>&pays=<pays>&numero=<numéro FLUGIA>
 */
export async function GET(req: Request) {
  const url = new URL(req.url);
  const back = (path: string) => NextResponse.redirect(new URL(path, url.origin));
  const v = await getViewer();
  if (!v) return back("/login");
  const source = url.searchParams.get("source") === "recrutement" ? "recrutement" : "maps";
  const prospectId = url.searchParams.get("id");
  if (!prospectId) return back("/whatsapp");

  const sb = await supabaseServer();
  const askedContact = source === "recrutement" ? url.searchParams.get("contact") : null;
  const { data: ct } = askedContact ? await sb.from("prospect_contacts").select("id").eq("id", askedContact).eq("company_id", prospectId).maybeSingle() : { data: null };
  const contactId = (ct?.id as string | undefined) ?? null;
  const table = source === "maps" ? "maps_prospects" : "prospect_companies";
  const { data: p } = await sb.from(table).select("id,country").eq("id", prospectId).eq("workspace_id", v.workspace.id).maybeSingle();
  if (!p) return back("/whatsapp");

  // Numéros que l'utilisateur peut utiliser (RLS) ; celui demandé, sinon celui du pays du prospect, sinon le premier
  const { data: nums } = await sb.from("wa_numbers").select("id,workspace_id,country,status").eq("workspace_id", v.workspace.id).neq("status", "disabled").order("created_at");
  const list = (nums ?? []) as Pick<WaNumber, "id" | "workspace_id" | "country" | "status">[];
  if (!list.length) return back("/reglages/whatsapp");
  const number = list.find((n) => n.id === url.searchParams.get("numero")) ?? list.find((n) => n.country && n.country === p.country) ?? list[0];

  const waId = toInternational(url.searchParams.get("tel"), url.searchParams.get("pays") ?? p.country ?? number.country);
  if (!waId || waId.length < 8) return back(source === "recrutement" ? `/prospects/${prospectId}` : "/prospects-maps");

  const { conversation } = await getOrCreateConversation(supabaseAdmin(), { number, waId, prospect: { source, id: prospectId, contactId } });
  return back(`/whatsapp?c=${conversation.id}`);
}
