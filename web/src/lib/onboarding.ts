import "server-only";
import { extensionStatus, getAiSettings, getIntegrations, listCalls, listMembers } from "./data";
import type { Viewer } from "./types";

export async function onboardingSteps(v: Viewer) {
  const [calls, ai, members, integ, ext] = await Promise.all([
    listCalls(v.workspace.id),
    getAiSettings(v.workspace.id),
    listMembers(v.workspace.id),
    getIntegrations(v.workspace.id),
    extensionStatus(v.user_id, v.workspace.id),
  ]);
  const real = calls.filter((c) => !c.is_example);
  const steps = [
    { label: "Ouvrir un appel d'exemple", href: `/appels/${calls.find((c) => c.is_example)?.id ?? ""}`, done: true },
    { label: "Décrire votre offre à l'IA", href: "/reglages/ia", done: !!(ai.offers || ai.company_context) },
    { label: "Installer l'extension Chrome", href: "/appels/nouveau", done: ext.connected || real.length > 0 },
    { label: "Enregistrer un premier appel", href: "/appels/nouveau", done: real.length > 0 },
    { label: "Préparer un email de suivi", href: "/appels", done: calls.some((c) => c.follow_up) },
    { label: "Inviter un collègue", href: "/reglages/membres", done: members.length > 1 },
    { label: "Connecter votre CRM", href: "/reglages/integrations", done: integ.length > 0 },
  ];
  return { steps, done: steps.filter((s) => s.done).length, total: steps.length, extension: ext.connected };
}
