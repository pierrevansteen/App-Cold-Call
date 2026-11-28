import { handleStripeEvent, stripe } from "@/lib/integrations/stripe";

export async function POST(req: Request) {
  const sig = req.headers.get("stripe-signature");
  const body = await req.text();
  try {
    const event = stripe().webhooks.constructEvent(body, sig!, process.env.STRIPE_WEBHOOK_SECRET!);
    await handleStripeEvent(event);
    return Response.json({ received: true });
  } catch (e) {
    return new Response(`Webhook invalide : ${(e as Error).message}`, { status: 400 });
  }
}
