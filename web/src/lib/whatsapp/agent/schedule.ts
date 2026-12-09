/** Horaires de l'agent (heure de Bruxelles). Sans dépendance serveur : testé dans tests/whatsapp-agent.test.ts. */

export type AgentSchedule = { ai_schedule: "always" | "outside_hours"; ai_hours_start: number; ai_hours_end: number; ai_days: number[] };

const TZ = "Europe/Brussels";
const DAY: Record<string, number> = { Mon: 1, Tue: 2, Wed: 3, Thu: 4, Fri: 5, Sat: 6, Sun: 7 };

/** Jour (1 = lundi … 7 = dimanche) et heure à Bruxelles. */
export function brusselsClock(date = new Date()): { day: number; hour: number } {
  const parts = new Intl.DateTimeFormat("en-GB", { timeZone: TZ, weekday: "short", hour: "2-digit", hourCycle: "h23" }).formatToParts(date);
  const day = DAY[parts.find((p) => p.type === "weekday")?.value ?? "Mon"] ?? 1;
  const hour = Number(parts.find((p) => p.type === "hour")?.value ?? 0);
  return { day, hour };
}

/** L'équipe est-elle à son poste (jour ouvré, entre l'heure de début et de fin) ? */
export function isOfficeOpen(s: AgentSchedule, date = new Date()): boolean {
  const { day, hour } = brusselsClock(date);
  return (s.ai_days ?? []).includes(day) && hour >= s.ai_hours_start && hour < s.ai_hours_end;
}

/** L'agent répond-il maintenant ? « always » : toujours ; « outside_hours » : seulement quand l'équipe n'est pas là. */
export function agentActiveNow(s: AgentSchedule, date = new Date()): boolean {
  return s.ai_schedule === "always" || !isOfficeOpen(s, date);
}
