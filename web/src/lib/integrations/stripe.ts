import "server-only";
import Stripe from "stripe";
import { supabaseAdmin } from "../supabase/server";

export const stripe = () => new Stripe(process.env.STRIPE_SECRET_KEY!);

export async function checkoutUrl(workspaceId: string, email: string): Promise<string> {
  const db = supabaseAdmin();
  const { data: ws } = await db.from("workspaces").select("stripe_customer_id,name").eq("id", workspaceId).single();
  const s = stripe();
  let customer = ws?.stripe_customer_id as string | undefined;
  if (!customer) {
    customer = (await s.customers.create({ email, name: ws?.name, metadata: { workspace_id: workspaceId } })).id;
    await db.from("workspaces").update({ stripe_customer_id: customer }).eq("id", workspaceId);
  }
  const session = await s.checkout.sessions.create({
    mode: "subscription",
    customer,
    line_items: [{ price: process.env.STRIPE_PRICE_ID!, quantity: 1 }],
    allow_promotion_codes: true,
    success_url: `${process.env.NEXT_PUBLIC_APP_URL}/reglages/facturation?ok=1`,
    cancel_url: `${process.env.NEXT_PUBLIC_APP_URL}/reglages/facturation`,
    metadata: { workspace_id: workspaceId },
    subscription_data: { metadata: { workspace_id: workspaceId } },
  });
  return session.url!;
}

export async function portalUrl(workspaceId: string): Promise<string | null> {
  const { data: ws } = await supabaseAdmin().from("workspaces").select("stripe_customer_id").eq("id", workspaceId).single();
  if (!ws?.stripe_customer_id) return null;
  const p = await stripe().billingPortal.sessions.create({
    customer: ws.stripe_customer_id,
    return_url: `${process.env.NEXT_PUBLIC_APP_URL}/reglages/facturation`,
  });
  return p.url;
}

export async function handleStripeEvent(event: Stripe.Event) {
  const db = supabaseAdmin();
  if (event.type.startsWith("customer.subscription.")) {
    const sub = event.data.object as Stripe.Subscription;
    const ws = sub.metadata.workspace_id;
    if (!ws) return;
    const active = ["active", "trialing", "past_due"].includes(sub.status);
    await db
      .from("workspaces")
      .update({ stripe_subscription_id: sub.id, subscription_status: sub.status, plan: active ? "pro" : "trial" })
      .eq("id", ws);
  }
}

/** Un nouvel appel peut-il être enregistré ? (essai limité, abonnement illimité) */
export async function canRecord(workspaceId: string): Promise<{ ok: boolean; used: number; limit: number | null }> {
  const db = supabaseAdmin();
  const { data: ws } = await db.from("workspaces").select("plan,trial_calls_limit").eq("id", workspaceId).single();
  const { count } = await db.from("calls").select("id", { count: "exact", head: true }).eq("workspace_id", workspaceId).eq("is_example", false);
  const used = count ?? 0;
  if (ws?.plan !== "trial") return { ok: true, used, limit: null };
  return { ok: used < (ws?.trial_calls_limit ?? 10), used, limit: ws?.trial_calls_limit ?? 10 };
}
