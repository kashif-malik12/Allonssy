# Allonssy — Post-Release & Marketing To-Do

**Updated:** `2026-12-26` · **Live Baseline:** `1.3.5+13` (Flutter Web live on `https://app.allonssy.com/`, Android `1.3.5 (13)` committed to Google Play `production`, Restaurant Web/POS & Pro Sites live)

---

## External Technical & Compliance Gates
- [ ] **Stripe live payments:** Add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` to `home-web:/home/deploy/supabase-project/.functions.env`, recreate `supabase-edge-functions`, and point Stripe webhook to `https://supabase.allonssy.com/functions/v1/stripe-webhook`.
- [ ] **Royal Food legal details & Go-Live:** Complete `[SIRET À COMPLÉTER]` and publisher name inside **Admin → Pages → Mentions légales** (`legal`), verify `privacy` & `terms`, run one final test order, then switch off **Private test mode**.
- [ ] **iOS App Store release (`1.3.2+10` → `1.3.5+13`):** Configure Apple signing secrets in GitHub Actions, run `.github/workflows/ios_build.yml`, upload to TestFlight / App Store Connect, add APNs + `GoogleService-Info.plist` for iOS push notifications, and update `ios` entry + App Store URL in `web/app_version.json`.
- [ ] **NF525 / LNE compliance check:** Confirm requirements with a French tax advisor / accountant before marketing POS as a certified primary VAT-liable cash register (`Article 286 I-3° bis CGI`).
- [ ] **RP-D10 thermal printer (optional):** Confirm connection type (USB / LAN / Bluetooth) and counter device (Windows PC / Android tablet); until then use official SII driver (`--kiosk-printing` on Chrome) or Android RawBT print service.

---

## Marketing & Real-World Activation (Primary Focus)
- [ ] **Onboard 3–5 pilot restaurants** onto live mode (use **Créneaux & Import** for ~2-min bulk menu upload; print QR flyer from **Marketing** tab; aim for `100+` real orders).
- [ ] **Onboard 10+ local professionals** (`pro-*.allonssy.com`) with live `#quote` quote/booking form enabled and email alerts verified.
- [ ] **Spark real resident engagement** in Ris-Orangis, Grigny & Évry-Courcouronnes (seed genuine questions, local events in **Quartier → Agenda**, 1-tap **Sondages / Polls**, and lost-pet/help alerts when real needs arise).
- [ ] **Verify Google Play rollout** of `1.3.5 (13)` (`edit 07133518195745228288`) once Google review completes.
- [ ] **Verify cron logs after 24–48h** on `home-web:/home/deploy/monitoring/` (`live_health.log`, `error_prune.log`, `weekend_guide.log`, `search_alerts.log`, `pro_leads.log`).
- [ ] **Decide pricing tiers** after collecting 3–5 live merchant case studies (Free basic listing/menu → paid Starter / Pro POS tiers).

---

## Future Engineering (Only After Traction)
- [ ] AI photo-to-menu / photo-to-listing scanner using `home-ai`.
- [ ] Table QR dine-in ordering (`?table=X`) + dedicated Kitchen Display Screen (`/kitchen`).
- [ ] In-house delivery zones + flat fee / minimum order.
- [ ] Photo attachment upload inside `pro-*.allonssy.com/#quote`.
- [ ] Zero-touch custom domains (automated DNS check + Caddy On-Demand TLS).
- [ ] External failover / managed Postgres replica once paying merchants rely on Friday-night uptime.
