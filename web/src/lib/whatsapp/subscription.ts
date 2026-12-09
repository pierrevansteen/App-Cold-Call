import "server-only";
import { explainMetaError, getSubscribedApps, getTokenApp, subscribeWaba } from "./meta";
import { numberWithToken, type Db } from "./server";

/**
 * Abonnement du compte WhatsApp Business à l'app Meta de FLUGIA. Sans lui, Meta n'envoie aucun message reçu au webhook,
 * même si l'URL est bien configurée (cas d'un compte de test resté abonné à l'app interne de Meta).
 */

export type SubscriptionStatus = { ok: boolean; message: string };

/** Vérifie que l'app du jeton figure parmi les apps abonnées au compte, et enregistre le résultat sur le numéro. */
export async function checkSubscription(db: Db, numberId: string): Promise<SubscriptionStatus> {
  let status: SubscriptionStatus;
  try {
    const { number, token } = await numberWithToken(db, numberId);
    const [app, subscribed] = await Promise.all([getTokenApp({ accessToken: token }), getSubscribedApps({ accessToken: token, wabaId: number.waba_id })]);
    const ok = subscribed.some((s) => s.id === app.id);
    const others = subscribed.filter((s) => s.id !== app.id).map((s) => s.name ?? s.id);
    status = ok
      ? { ok, message: `Messages reçus transmis à l'app ${app.name ?? app.id}.` }
      : { ok, message: `Le compte WhatsApp n'est pas abonné à l'app ${app.name ?? app.id}${others.length ? ` (abonné à : ${others.join(", ")})` : ""} : Meta n'envoie pas les messages reçus. Cliquez sur « Réabonner ».` };
  } catch (e) {
    status = { ok: false, message: `Vérification impossible : ${explainMetaError(e)}` };
  }
  await db.from("wa_numbers").update(status.ok ? { subscribed_at: new Date().toISOString(), subscription_error: null } : { subscription_error: status.message }).eq("id", numberId);
  return status;
}

/** Abonne (à nouveau) le compte WhatsApp du numéro à l'app, puis vérifie. */
export async function resubscribe(db: Db, numberId: string): Promise<SubscriptionStatus> {
  try {
    const { number, token } = await numberWithToken(db, numberId);
    await subscribeWaba({ accessToken: token, wabaId: number.waba_id });
  } catch (e) {
    const message = `Abonnement refusé par Meta : ${explainMetaError(e)} Vérifiez que l'utilisateur système a bien le compte WhatsApp dans ses actifs (contrôle total).`;
    await db.from("wa_numbers").update({ subscription_error: message }).eq("id", numberId);
    return { ok: false, message };
  }
  return checkSubscription(db, numberId);
}
