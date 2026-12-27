# Allonssy

[Engineering](AGENTS.md) · [Change log](DECISIONS.md) · [Rules](NOTES.md)

Allonssy brings neighbourhood news, mutual help, local trade and merchant discovery into one bilingual service. Start in Ris-Orangis, Grigny and Évry-Courcouronnes in Grand Paris Sud. A resident should be able to browse without signing in, find a nearby service or current menu, then join when ready to ask, reply or sell. Merchants gain a local audience without marketplace commission.

## Growing one area at a time

1. **Earn repeat visits.** Combine searchable Actu 91 articles, neighbourhood posts, short videos and local offers. Encourage people to share in relevant community groups. The marketing plan targets one daily group share, 3–4 TikToks a week and a response to an early genuine request within ten minutes.
2. **Bring merchants into the loop.** Use storefront QR links, flyers and local traffic evidence. The plan targets outreach to 50 restaurants and 100 professionals with pre-created listings. Invite free profile claims, keep menus current and demonstrate the restaurant storefront and POS. Verify ownership before granting access.
3. **Test paid visibility later.** Proposed Pro options include featured lunch menus, flash offers and verified badges. No paid price is assumed. The public promise is free discovery and a commission-free marketplace. Expand toward Corbeil-Essonnes, Draveil, Viry-Châtillon, Juvisy and Sainte-Geneviève-des-Bois as local participation grows.

## What counts as progress

Separate resident posts, replies, returning neighbours, claimed merchants and current menus from automated content or pre-created listings. Review reports and blocking alongside activity. A synchronized restaurant menu, such as Royal Food in Évry, demonstrates local utility. It does not establish a paid subscription.

The sources for this strategy are `web/accueil.html`, `web/plan.html`, `web/merchants/index.html` and the resident and merchant applications. Treat plan counts and schedules as dated targets. Check actual versions and running jobs separately.

## Delivery baseline

- **Android** (`com.allonssy.app`, Google Play; `version: 1.3.4+12` in `pubspec.yaml` — Play production rollout recorded `2026-12-25` in [DECISIONS.md](DECISIONS.md)).
- **Web** (`https://app.allonssy.com`, `https://royalfood.allonssy.com`, `https://*.allonssy.com`, `https://pro-*.allonssy.com`).
- **iOS** (`1.3.4+12` synced in `pubspec.yaml` + `RunnerTests` + `.github/workflows/ios_build.yml` macOS CI workflow; `GoogleService-Info.plist` & Apple signing required to publish to App Store Connect — `web/app_version.json` keeps `ios: 1.3.2+10` until uploaded).
- **Access Model:** Supports **guest browsing** for public routes (`/feed`, `/search`, `/marketplace`, `/gigs`, `/restaurants`, `/businesses`, `/foods`, `/p/:id`, `/post/:id` and SEO aliases `/actu/`, `/bonplan/`, `/entraide/`) plus authenticated onboarding (`/complete-profile` → `/feed-setup`) and admin routes (`/adminlive`, `/admin/review`, gated by `profiles.is_admin = true`).
- **Languages:** Bilingual **French (`fr`)** (default) and **English (`en`)** via `lib/core/localization/app_locale_controller.dart`, `app_localizations.dart`, and `browser_language*.dart`.
- **Operating Entity:** Tradister SASU (France).

The full Git repository lives on `home-web:/home/deploy/projects/allonssy` (`main`, `version: 1.3.4+12` as of `2026-12-25`), and `F:/Dev Projects/Allonssy/app` is a Flutter sparse checkout. On `2026-12-25`, web portals gained the Shopify-style Theme Studio (6 presets, split-screen live preview, drag-and-drop section builder, draft/publish/revert), full Marketing Suite (conversion funnel, UTM attribution, VIP CRM + CSV, Resend email broadcasts, welcome popup, GA4/Meta/TikTok pixels), Checkout Promo Codes, Cart Upsells, Item Badges/Featured, Loyalty Stamp Cards, Auto Open-Now status, JSON-LD SEO, Extra Editable Pages, Custom Domain requests, and Google/Meta Product Feed CSV export. The public web tree and app stores have their own release histories.

## Maintenance backlog recorded on 2026-12-21

- `home-web:/home/deploy/bin/seo_prerender.py` is **older** than local `scripts/seo_prerender.py` (lacks JSON-LD/sitemap/robots and contains a hardcoded fallback anon JWT) — do not overwrite local with the VM copy; consider redeploying the env-driven local version when updating `seo_prerender`.
  - `home-web:/home/deploy/bin/audit_and_polish_catalog.py` is slightly older than local (missing `auto_sync_disabled` and `restaurant_store_id IS NULL` guards).
  - **Version-file sync (`2026-12-25`):** `web/app_version.json` matches live `/var/www/local_social_web/app_version.json`: **`android: 1.3.4+12`**, **`web: 1.3.4+12`**, and **`ios: 1.3.2+10`** (until an iOS build is uploaded).
  - Local git branch `worktree-agent-a53c81ca` (`b080fb6`) is behind `main` (can be pruned once confirmed unneeded).
  - Uncommitted/local scratch artifacts in root (`flutter_01..06.log`, `flutter_01.png`, `analyze_output.txt`, `web_build.log`) — ignored or clean up as needed.
## Current Release & Focus (2026-12-26)

- **Codebase baseline:** `1.3.6+14` (branch `main`, CI via `.github/workflows/ci.yml`, `40/40` Flutter tests passing).
- **Primary product surfaces:** Resident App (Feed with `ACTU`/`VOISIN`, Marketplace with Free/Don & Saved Search Alerts, Gigs with Reviews, Hyper-Local Hub with Alerts/Events/Polls), Restaurant Storefronts + POS + Theme Studio + Stripe-ready checkout + Pickup Slots, and Professional Sites with live Quote/Booking Inbox + PDF Devis/Facture.
- **Next phase:** Codebase is feature-locked for marketing & activation. Focus exclusively on onboarding the first **3–5 real restaurants** (switch out of Test Mode, complete legal page SIRET placeholders), **10+ local professionals**, and seeding real local neighbourhood discussions/events.
- **Restaurant POS status (`2026-12-27`):** Fixed `c044b8a` (`growth_tools.js` top-level `say()` + `pos_view.js` offline queue declarations), deployed `?v=market3` chain to `/var/www/local_social_web/restaurant_web/`, verified in headless Chrome CDP.
- **Live releases (`1.3.6+14`):** Flutter Web `1.3.6+14` deployed to `https://app.allonssy.com/` and Android `1.3.6 (14)` committed to Google Play `production` (`edit 10132998680816475156`).
- **Remaining external gates (when ready):** Stripe live keys (`.functions.env`), iOS App Store upload + APNs, Royal Food Test Mode → Live toggle, and NF525/LNE certification advice.
- **Printer note:** Seiko Instruments **RP-D10** works indirectly via OS driver / Chrome `--kiosk-printing` or Android RawBT print service; no raw ESC/POS SDK is bundled yet.
## Post-Release & Marketing To-Do (`2026-12-26`)

### External Technical & Compliance Gates
- [ ] **Stripe live payments:** Add `STRIPE_SECRET_KEY` and `STRIPE_WEBHOOK_SECRET` to `home-web:/home/deploy/supabase-project/.functions.env`, recreate `supabase-edge-functions`, and point Stripe webhook to `https://supabase.allonssy.com/functions/v1/stripe-webhook`.
- [ ] **Royal Food legal details & Go-Live:** Complete `[SIRET À COMPLÉTER]` and publisher name inside **Admin → Pages → Mentions légales** (`legal`), verify `privacy` & `terms`, run one final test order, then switch off **Private test mode**.
- [ ] **iOS App Store release (`1.3.2+10` → `1.3.5+13`):** Configure Apple signing secrets in GitHub Actions, run `.github/workflows/ios_build.yml`, upload to TestFlight / App Store Connect, add APNs + `GoogleService-Info.plist` for iOS push notifications, and update `ios` entry + App Store URL in `web/app_version.json`.
- [ ] **NF525 / LNE compliance check:** Confirm requirements with a French tax advisor / accountant before marketing POS as a certified primary VAT-liable cash register (`Article 286 I-3° bis CGI`).
- [ ] **AI Vision Photo-to-Listing activation (`ai-listing-draft`):** Configure `GEMINI_API_KEY` (or `OLLAMA_VISION_URL` + `OLLAMA_VISION_MODEL` pointing to `home-ai` Tailscale IP) in `home-web:/home/deploy/supabase-project/.functions.env`, copy `supabase/functions/ai-listing-draft/` into `volumes/functions/`, and recreate `supabase-edge-functions` so photo auto-fill switches from Quick Templates to live image recognition.
- [ ] **RP-D10 thermal printer (optional):** Confirm connection type (USB / LAN / Bluetooth) and counter device (Windows PC / Android tablet); until then use official SII driver (`--kiosk-printing` on Chrome) or Android RawBT print service.

### Marketing & Real-World Activation (Primary Focus)
- [ ] **Onboard 3–5 pilot restaurants** onto live mode (use **Créneaux & Import** for ~2-min bulk menu upload; print QR flyer from **Marketing** tab; aim for `100+` real orders).
- [ ] **Onboard 10+ local professionals** (`pro-*.allonssy.com`) with live `#quote` quote/booking form enabled and email alerts verified.
- [ ] **Spark real resident engagement** in Ris-Orangis, Grigny & Évry-Courcouronnes (genuine questions, local events in **Quartier → Agenda**, 1-tap **Sondages / Polls**, and real lost-pet/help alerts).
- [ ] **Verify Google Play rollout** of `1.3.5 (13)` (`edit 07133518195745228288`) once Google review completes.
- [ ] **Verify cron logs after 24–48h** on `home-web:/home/deploy/monitoring/` (`live_health.log`, `error_prune.log`, `weekend_guide.log`, `search_alerts.log`, `pro_leads.log`).
- [ ] **Decide pricing tiers** after collecting 3–5 live merchant case studies (Free basic listing/menu → paid Starter / Pro POS tiers).

### Future Engineering (Only After Traction)
- [ ] AI photo-to-menu / photo-to-listing scanner using `home-ai`.
- [ ] Table QR dine-in ordering (`?table=X`) + dedicated Kitchen Display Screen (`/kitchen`).
- [ ] In-house delivery zones + flat fee / minimum order.
- [ ] Photo attachment upload inside `pro-*.allonssy.com/#quote`.
- [ ] Zero-touch custom domains (automated DNS check + Caddy On-Demand TLS).
- [ ] External failover / managed Postgres replica once paying merchants rely on Friday-night uptime.
