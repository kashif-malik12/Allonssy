// Supabase Edge Function: stripe-webhook
// Verifies Stripe HMAC-SHA256 signature and marks restaurant orders as paid.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

async function verifyStripeSignature(payload: string, sigHeader: string, secret: string): Promise<boolean> {
  const parts = Object.fromEntries(sigHeader.split(",").map((p) => p.split("=")));
  const timestamp = parts["t"];
  const signature = parts["v1"];
  if (!timestamp || !signature) return false;
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey(
    "raw",
    encoder.encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["sign"],
  );
  const signed = await crypto.subtle.sign("HMAC", key, encoder.encode(`${timestamp}.${payload}`));
  const expected = Array.from(new Uint8Array(signed)).map((b) => b.toString(16).padStart(2, "0")).join("");
  if (expected.length !== signature.length) return false;
  let diff = 0;
  for (let i = 0; i < expected.length; i++) diff |= expected.charCodeAt(i) ^ signature.charCodeAt(i);
  return diff === 0;
}

Deno.serve(async (req) => {
  if (req.method !== "POST") return new Response("Method not allowed", { status: 405 });
  const secret = Deno.env.get("STRIPE_WEBHOOK_SECRET");
  if (!secret) return new Response(JSON.stringify({ error: "webhook_not_configured" }), { status: 503 });

  const body = await req.text();
  const sig = req.headers.get("stripe-signature") ?? "";
  const valid = await verifyStripeSignature(body, sig, secret);
  if (!valid) return new Response(JSON.stringify({ error: "invalid_signature" }), { status: 400 });

  const event = JSON.parse(body);
  if (event.type === "checkout.session.completed") {
    const session = event.data?.object;
    const orderId = session?.metadata?.order_id;
    if (orderId) {
      const supabase = createClient(
        Deno.env.get("SUPABASE_URL") ?? "",
        Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
      );
      await supabase
        .from("restaurant_orders")
        .update({ payment_status: "paid", payment_method: "card", stripe_checkout_session_id: session.id })
        .eq("id", orderId)
        .eq("payment_status", "pending");
    }
  }
  return new Response(JSON.stringify({ received: true }), { status: 200, headers: { "Content-Type": "application/json" } });
});
