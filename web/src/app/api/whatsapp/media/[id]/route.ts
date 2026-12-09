import { supabaseAdmin, supabaseServer } from "@/lib/supabase/server";
import { downloadMedia, getMediaUrl } from "@/lib/whatsapp/meta";
import { numberWithToken } from "@/lib/whatsapp/server";

export const dynamic = "force-dynamic";

/**
 * Photo, vocal ou document reçu sur WhatsApp. Meta ne fournit qu'une URL temporaire protégée par le jeton du numéro :
 * l'app la télécharge pour l'utilisateur, après avoir vérifié qu'il a accès à la conversation (RLS).
 */
export async function GET(_req: Request, { params }: { params: Promise<{ id: string }> }) {
  const { id } = await params;
  const sb = await supabaseServer();
  const { data: m } = await sb.from("wa_messages").select("media_id,media_mime,media_name,wa_conversations(number_id)").eq("id", id).maybeSingle();
  const numberId = (m?.wa_conversations as unknown as { number_id: string } | null)?.number_id;
  if (!m?.media_id || !numberId) return new Response("Introuvable", { status: 404 });
  try {
    const { token } = await numberWithToken(supabaseAdmin(), numberId);
    const meta = await getMediaUrl({ accessToken: token, mediaId: m.media_id });
    const file = await downloadMedia({ accessToken: token, url: meta.url });
    const type = m.media_mime ?? meta.mime_type ?? file.headers.get("content-type") ?? "application/octet-stream";
    const name = (m.media_name ?? `whatsapp-${id}`).replace(/[^\w.\- ]/g, "_");
    return new Response(file.body, {
      headers: {
        "Content-Type": type,
        "Content-Disposition": `${/^(image|audio|video)\//.test(type) ? "inline" : "attachment"}; filename="${name}"`,
        "Cache-Control": "private, max-age=3600",
      },
    });
  } catch (e) {
    return new Response(e instanceof Error ? e.message : "Média indisponible", { status: 502 });
  }
}
