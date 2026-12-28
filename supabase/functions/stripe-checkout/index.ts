// Supabase Edge Function: stripe-checkout
// Creates a Stripe Checkout Session for an existing restaurant order (pay online).
// Requires STRIPE_SECRET_KEY (and SUPABASE_URL / SUPABASE_SERVICE_ROLE_KEY) in runtime env.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2.49.1";

function resolveCorsOrigin(req: Request): string {
  const origin = (req.headers.get("origin") ?? "").trim();
  if (!origin) return "https://app.allonssy.com";
  if (
    origin === "https://allonssy.com" ||
    origin === "https://app.allonssy.com" ||
    /^https:\/\/[a-z0-9-]+\.allonssy\.com$/i.test(origin) ||
    /^http:\/\/(?:localhost|127\.0\.0\.1)(?::\d+)?$/i.test(origin)
  ) {
    return origin;
  }
  return "https://app.allonssy.com";
}

function getCorsHeaders(req: Request, extraHeaders = ""): Record<string, string> {
  return {
    "Access-Control-Allow-Origin": resolveCorsOrigin(req),
    "Vary": "Origin",
    "Access-Control-Allow-Headers": extraHeaders
      ? `authorization, x-client-info, apikey, content-type, ${extraHeaders}`
      : "authorization, x-client-info, apikey, content-type",
    "Access-Control-Allow-Methods": "POST, OPTIONS",
  };
}

Deno.serve(async (req) => {
  const corsHeaders = getCorsHeaders(req);
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const stripeKey = Deno.env.get("STRIPE_SECRET_KEY");
  if (!stripeKey) {
    return new Response(
      JSON.stringify({
        error: "stripe_not_configured",
        message: "Online card payments require STRIPE_SECRET_KEY to be configured on the server.",
      }),
      { status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }

  try {
    const { tracking_token, success_url, cancel_url } = await req.json();
    if (!tracking_token || !/^[0-9a-f-]{36}$/i.test(String(tracking_token))) {
      return new Response(JSON.stringify({ error: "Invalid tracking token" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const supabase = createClient(
      Deno.env.get("SUPABASE_URL") ?? "",
      Deno.env.get("SUPABASE_SERVICE_ROLE_KEY") ?? "",
    );

    const { data: order, error: orderErr } = await supabase
      .from("restaurant_orders")
      .select("id, store_id, order_number, total_price, payment_status, order_tracking_token, restaurant_stores(name, slug, currency, online_payments_enabled, stripe_account_id)")
      .eq("order_tracking_token", tracking_token)
      .single();

    if (orderErr || !order) {
      return new Response(JSON.stringify({ error: "Order not found" }), {
        status: 404,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const store = Array.isArray(order.restaurant_stores) ? order.restaurant_stores[0] : order.restaurant_stores;
    if (!store?.online_payments_enabled) {
      return new Response(JSON.stringify({ error: "Online payment not enabled for this store" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const amountCents = Math.round(Number(order.total_price || 0) * 100);
    if (amountCents < 50) {
      return new Response(JSON.stringify({ error: "Order total below minimum card amount" }), {
        status: 400,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const safeOrigin = `https://${store.slug}.allonssy.com`;
    const okUrl = typeof success_url === "string" && success_url.startsWith(safeOrigin)
      ? success_url
      : `${safeOrigin}/?order=${order.order_tracking_token}&paid=1`;
    const noUrl = typeof cancel_url === "string" && cancel_url.startsWith(safeOrigin)
      ? cancel_url
      : `${safeOrigin}/?order=${order.order_tracking_token}&paid=0`;

    const params = new URLSearchParams();
    params.set("mode", "payment");
    params.set("success_url", okUrl);
    params.set("cancel_url", noUrl);
    params.set("line_items[0][quantity]", "1");
    params.set("line_items[0][price_data][currency]", (store.currency || "eur").toLowerCase());
    params.set("line_items[0][price_data][unit_amount]", String(amountCents));
    params.set("line_items[0][price_data][product_data][name]", `${store.name} — Commande #${order.order_number}`);
    params.set("metadata[order_id]", order.id);
    params.set("metadata[store_id]", order.store_id);
    params.set("metadata[tracking_token]", order.order_tracking_token);

    const headers: Record<string, string> = {
      Authorization: `Bearer ${stripeKey}`,
      "Content-Type": "application/x-www-form-urlencoded",
    };
    if (store.stripe_account_id) {
      headers["Stripe-Account"] = store.stripe_account_id;
    }

    const stripeRes = await fetch("https://api.stripe.com/v1/checkout/sessions", {
      method: "POST",
      headers,
      body: params.toString(),
    });
    const session = await stripeRes.json();
    if (!stripeRes.ok) {
      return new Response(JSON.stringify({ error: "stripe_error", detail: session?.error?.message || "Checkout failed" }), {
        status: 502,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    await supabase
      .from("restaurant_orders")
      .update({ stripe_checkout_session_id: session.id, payment_method: "card" })
      .eq("id", order.id);

    return new Response(JSON.stringify({ url: session.url, session_id: session.id }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (err) {
    return new Response(JSON.stringify({ error: String(err?.message || err) }), {
      status: 500,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
