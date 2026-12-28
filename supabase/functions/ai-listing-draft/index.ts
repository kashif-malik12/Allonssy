import "jsr:@supabase/functions-js/edge-runtime.d.ts";

const VALID_CATEGORIES = [
  "house_sale", "house_rent", "mobile_phone", "computers", "bikes",
  "electronics", "fashion", "home_garden", "vehicles", "sports",
  "books", "toys", "other",
];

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
  if (req.method === "OPTIONS") {
    return new Response("ok", { headers: corsHeaders });
  }
  if (req.method !== "POST") {
    return new Response(JSON.stringify({ ok: false, error: "method_not_allowed" }), {
      status: 405, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { image_base64, mime_type = "image/jpeg", lang = "fr" } = await req.json();
    if (!image_base64 || typeof image_base64 !== "string") {
      return new Response(JSON.stringify({ ok: false, error: "missing_image" }), {
        status: 400, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const geminiKey = Deno.env.get("GEMINI_API_KEY") ?? "";
    const ollamaUrl = Deno.env.get("OLLAMA_VISION_URL") ?? "";
    const ollamaModel = Deno.env.get("OLLAMA_VISION_MODEL") ?? "llava";
    const prompt = lang === "en"
      ? `Analyze this marketplace item photo. Return ONLY valid JSON with keys: title (max 60 chars), category (one of: ${VALID_CATEGORIES.join(", ")}), condition (one of: new, like_new, good, fair), price_eur (number or null), description (max 180 chars).`
      : `Analyse cette photo d'article pour une petite annonce locale. Retourne UNIQUEMENT un JSON valide avec les clés: title (max 60 car.), category (un parmi: ${VALID_CATEGORIES.join(", ")}), condition (un parmi: new, like_new, good, fair), price_eur (nombre ou null), description (max 180 car.).`;

    let text = "";
    if (geminiKey) {
      const r = await fetch(
        `https://generativelanguage.googleapis.com/v1beta/models/gemini-2.5-flash:generateContent?key=${encodeURIComponent(geminiKey)}`,
        {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            contents: [{
              parts: [
                { text: prompt },
                { inline_data: { mime_type, data: image_base64 } },
              ],
            }],
            generationConfig: { responseMimeType: "application/json" },
          }),
        },
      );
      if (!r.ok) {
        return new Response(JSON.stringify({ ok: false, error: "ai_provider_error" }), {
          status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const data = await r.json();
      text = data?.candidates?.[0]?.content?.parts?.[0]?.text ?? "";
    } else if (ollamaUrl) {
      const r = await fetch(`${ollamaUrl.replace(/\/$/, "")}/api/generate`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          model: ollamaModel,
          prompt,
          images: [image_base64],
          stream: false,
          format: "json",
        }),
      });
      if (!r.ok) {
        return new Response(JSON.stringify({ ok: false, error: "ai_provider_error" }), {
          status: 502, headers: { ...corsHeaders, "Content-Type": "application/json" },
        });
      }
      const data = await r.json();
      text = data?.response ?? "";
    } else {
      return new Response(JSON.stringify({ ok: false, reason: "ai_not_configured" }), {
        status: 503, headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const parsed = JSON.parse(text);
    const category = VALID_CATEGORIES.includes(parsed?.category) ? parsed.category : "other";
    const condition = ["new", "like_new", "good", "fair"].includes(parsed?.condition) ? parsed.condition : "good";
    return new Response(JSON.stringify({
      ok: true,
      draft: {
        title: String(parsed?.title ?? "").slice(0, 60),
        category,
        condition,
        price_eur: typeof parsed?.price_eur === "number" ? parsed.price_eur : null,
        description: String(parsed?.description ?? "").slice(0, 240),
      },
    }), {
      status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch (e) {
    return new Response(JSON.stringify({ ok: false, error: String(e) }), {
      status: 500, headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }
});
