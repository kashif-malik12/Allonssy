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

- **Codebase baseline:** `1.3.5+13` (branch `main`, CI via `.github/workflows/ci.yml`, `40/40` Flutter tests passing).
- **Primary product surfaces:** Resident App (Feed with `ACTU`/`VOISIN`, Marketplace with Free/Don & Saved Search Alerts, Gigs with Reviews, Hyper-Local Hub with Alerts/Events/Polls), Restaurant Storefronts + POS + Theme Studio + Stripe-ready checkout + Pickup Slots, and Professional Sites with live Quote/Booking Inbox + PDF Devis/Facture.
- **Next phase:** Codebase is feature-locked for marketing & activation. Focus exclusively on onboarding the first **3–5 real restaurants** (switch out of Test Mode, complete legal page SIRET placeholders), **10+ local professionals**, and seeding real local neighbourhood discussions/events.
- **Live releases (`1.3.5+13`):** Flutter Web live at `https://app.allonssy.com/`, Android `1.3.5 (13)` committed to Google Play `production` (`edit 07133518195745228288`), Restaurant Web + POS and Pro Sites live.
- **Remaining external gates (when ready):** Stripe live keys (`.functions.env`), iOS App Store upload + APNs, Royal Food Test Mode → Live toggle, and NF525/LNE certification advice.
- **Printer note:** Seiko Instruments **RP-D10** works indirectly via OS driver / Chrome `--kiosk-printing` or Android RawBT print service; no raw ESC/POS SDK is bundled yet.
