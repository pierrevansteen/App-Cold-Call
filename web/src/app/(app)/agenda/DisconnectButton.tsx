"use client";
import { useTransition } from "react";
import { disconnectCalendar } from "@/app/actions";

export function DisconnectButton({ id }: { id: string }) {
  const [pending, start] = useTransition();
  return (
    <button
      disabled={pending}
      onClick={() => confirm("Déconnecter cet agenda ?") && start(() => disconnectCalendar(id))}
      className="ml-1 text-muted hover:text-bad"
      aria-label="Déconnecter"
      title="Déconnecter"
    >
      ×
    </button>
  );
}
