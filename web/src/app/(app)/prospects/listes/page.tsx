import { redirect } from "next/navigation";

/** La création et la gestion des listes ont rejoint Réglages › Listes de prospection. */
export default async function OldWatchlists({ searchParams }: { searchParams: Promise<Record<string, string>> }) {
  const p = new URLSearchParams(await searchParams);
  redirect(`/reglages/listes${p.size ? `?${p}` : ""}`);
}
