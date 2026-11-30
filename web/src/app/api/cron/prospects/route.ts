import { collectAll } from "@/lib/prospects/collect";

export const maxDuration = 300;
export const dynamic = "force-dynamic";

const TZ = "Europe/Brussels";
const RUN_HOUR = 6;

/**
 * Tâche planifiée Vercel (vercel.json). Vercel ne connaît que l'heure UTC : la tâche est déclenchée à 4 h et 5 h UTC,
 * et ne s'exécute que lorsqu'il est 6 h à Bruxelles / Paris (5 h UTC en hiver, 4 h UTC en été).
 * `?force=1` lance la collecte quelle que soit l'heure.
 */
export async function GET(req: Request) {
  const secret = process.env.CRON_SECRET;
  if (!secret || req.headers.get("authorization") !== `Bearer ${secret}`) return new Response("Non autorisé", { status: 401 });
  const hour = Number(new Intl.DateTimeFormat("en-GB", { timeZone: TZ, hour: "2-digit", hourCycle: "h23" }).format(new Date()));
  if (hour !== RUN_HOUR && !new URL(req.url).searchParams.has("force"))
    return Response.json({ skipped: `Il est ${hour} h à Bruxelles : la collecte tourne à ${RUN_HOUR} h.` });
  return Response.json(await collectAll());
}
