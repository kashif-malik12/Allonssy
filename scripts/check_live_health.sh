#!/usr/bin/env bash
set -euo pipefail
UA="Mozilla/5.0 AllonssyHealthCheck/1.0"
FAIL=0
check() {
  local name="$1" url="$2" expect="$3" ctype="${4:-}"
  local hdr code actual_ct
  hdr=$(curl -sI -A "$UA" --max-time 10 "$url" || true)
  code=$(echo "$hdr" | awk 'NR==1{print $2}')
  actual_ct=$(echo "$hdr" | grep -i '^content-type:' | tr -d '\r' | head -n 1 || true)
  if [[ "$code" == "$expect" ]] && { [[ -z "$ctype" ]] || echo "$actual_ct" | grep -qi "$ctype"; }; then
    echo "OK   [$code] $name ($actual_ct)"
  else
    echo "FAIL [$code != $expect | $actual_ct] $name ($url)"
    FAIL=1
  fi
}
check "Main app" "https://app.allonssy.com/" "200" "text/html"
check "Royal Food storefront" "https://royalfood.allonssy.com/" "200" "text/html"
check "Royal Food static Tailwind CSS" "https://royalfood.allonssy.com/src/tailwind.css?v=market2" "200" "text/css"
check "Royal Food storefront CSS" "https://royalfood.allonssy.com/src/storefront.css?v=market2" "200" "text/css"
check "Royal Food consent module" "https://royalfood.allonssy.com/src/consent_and_errors.js?v=market2" "200" "javascript"
check "Royal Food main module" "https://royalfood.allonssy.com/src/main.js?v=market2" "200" "javascript"
check "Pro preview" "https://pro-preview.allonssy.com/" "200" "text/html"
sc=$(curl -s -o /dev/null -w "%{http_code}" -A "$UA" -X POST -H "Content-Type: application/json" -d '{}' --max-time 10 "https://supabase.allonssy.com/functions/v1/stripe-checkout" || echo "000")
if [[ "$sc" == "503" ]]; then echo "OK   [$sc] Stripe Checkout graceful unconfigured response"; else echo "FAIL [$sc != 503] Stripe Checkout"; FAIL=1; fi
if curl -s -A "$UA" --max-time 10 "https://royalfood.allonssy.com/" | grep -q "cdn.tailwindcss.com"; then
  echo "FAIL Tailwind CDN still referenced!"
  FAIL=1
else
  echo "OK   Tailwind CDN removed from live index.html"
fi
exit $FAIL
