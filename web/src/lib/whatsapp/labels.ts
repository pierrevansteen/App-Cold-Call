/** Libellés et couleurs des statuts WhatsApp affichés dans l'interface. */
export const CAMPAIGN_STATUS: Record<string, { label: string; tone: string }> = {
  draft: { label: "Brouillon", tone: "bg-softer text-muted" },
  sending: { label: "En cours", tone: "bg-soft text-cta" },
  paused: { label: "En pause", tone: "bg-warn-bg text-warn" },
  done: { label: "Terminée", tone: "bg-good-bg text-good" },
  cancelled: { label: "Arrêtée", tone: "bg-softer text-muted" },
};
