import { collectAll } from "@/lib/prospects/collect";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

/** Tâche planifiée Vercel (vercel.json) : nouvelles offres de tous les espaces, chaque matin. */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Non autorisé", { status: 401 });
  const report = await collectAll();
  return Response.json(report);
}
