# Allonssy change log

[Product](PROJECT.md) · [Engineering](AGENTS.md) · [Rules](NOTES.md)

Record the date, what changed, why it changed and how it was verified. Append new entries at the end. Keep raw execution output in History.

## 2026-12-21 | Synchronization and maintenance

- **Live & Synced:** VM code (`restaurant_web/`, `professional_web/`, `muse/`, `marketing/`, `supabase/migrations/` through `20261219200000`, Flutter admin/moderation/i18n updates) was synced locally on `2026-12-21` (`48af56e`), control-room path updated to `Home-Web-Ops` (`9d6e709`), and 4 newer live ops scripts from `home-web:/home/deploy/bin/` (`backup_supabase_vps.sh`, `backup_to_cloudflare_r2.sh`, `critical_server_alert.py`, `daily_server_summary.py`) were synced into `scripts/` (`e4792e7`).
- **Completed Maintenance (`2026-12-21`):**
  - Git remote URL updated to `https://github.com/kashif-malik12/Allonssy.git`.
  - Local backups refreshed from `home-web` via `scripts/sync_backups_from_vps.ps1` (fixed trailing-backslash `scp` bug): `backups_external/latest/manifest.txt` is now **`2026-12-21T03-15-01Z`** (`web-hosting-01`), `fiscal_archives/2026-12/` synced through `2026-12-21T03-15-01Z`, and `backups_external/tradister/{compte,plan}` synced (`compte/backups/evidence-review.json` skipped due to remote `Permission denied`).
- **Live Verification (`home-web`, `2026-12-21`):** `/var/www/local_social_web/{restaurant_web/src,professional_web,accueil.html,app_version.json,merchants/index.html}` and all 3 Supabase Edge Functions (`push-dispatch`, `admin-delete-user`, `admin-user-auth`) match local `main`. `/home/deploy/projects/allonssy/` has older copies of several files than local `main` (expected — GitHub `main` is source of truth).

## 2026-12-22 | Documentation split

Separated product scope, technical guidance, change history and permanent rules so each can be updated independently. Verified the four files and preserved the previous guides in the migration backup.

## 2026-12-22 | Connected the growth plan to product surfaces

Compared the neighbourhood landing page, three-phase marketing plan, Flutter routes and services, restaurant POS modules, professional storefront and update manifest. The local package is 1.3.3+11 while the older server source is 1.3.2+10. Recorded these separately from app store availability. No store release, campaign or POS data change was made.

## 2026-12-24 | Server-only Allonssy migration & Royal Food POS upgrades

- **Royal Food POS (`restaurant_web`, live as `menus14` / `guest10`):**
  - Added cash/card payment method (`Règlement : Espèces` / `Carte`, `Payment: Cash` / `Card`) in small centered footer text above the thank-you line on thermal receipts (`royalTicket` and fallback template), and included `payment_method` when printing directly on Live Order completion.
  - Added a larger, draggable floating calculator toggle button before the FR/EN language switch in the top POS header (keyboard supported, closes on toggle/`×`/`Escape`/lock).
  - Reordered Add/Edit Item modal (`Category` → `Item` → `Description` → `Image` → `Price`), defaulted to a single price input with on-demand **`+ Add variant price`** and **`+ Upgrade`**, normalized 5 single-size `royalfood` items in live Postgres (`sizes: []`, backup saved on `home-web:/home/deploy/backups/restaurant_web_20261224/single_size_items_backup.json`; `GRANT SELECT, UPDATE ON public.restaurant_items TO service_role;`), hid `Standard`/`Unique`/`Format 1` and single-size labels on invoices/receipts, and formatted real size choices under items as `+ MENU`.
  - Added nested option **`upgrades`** (`[{ name, price }]`) to Variant Groups, Add/Edit Item (single price, per-size, and per-product customized steps), POS customizer, and public menu storefront (`menu_view.js`).
- **Server-only split (`home-web` + Flutter sparse checkout):**
  - Committed and pushed `ad512bb` to `origin/main`.
  - Converted `home-web:/home/deploy/projects/allonssy` into the full Git repo tracking `git@github-push:kashif-malik12/Allonssy.git` (`main`), preserving live `.env`, `.env.local`, `muse/.env`, `marketing/.campaign/`, `backups_external/`, and `marketing/run-campaign` (`+x`), and copied local `output/videos/` + `backups_external/fiscal_archives/` to `home-web`.
  - Switched `F:\Dev Projects\Allonssy` to Git sparse-checkout (`--cone`) keeping only the Flutter app (`lib`, `android`, `ios`, `linux`, `macos`, `windows`, `web`, `assets`, `test`, `scripts`) and root configs/guides; removed `restaurant_web`, `professional_web`, `marketing`, `muse`, `supabase`, `docs`, `play_store_assets`, `play_store_assets+`, `output`, `backups_external`, and `.github` from the PC.

## 2026-12-25 | Owner Website Admin, 4 Designs, Marketing Portal & App Release 1.3.4+12

- **Database (`20261225184500_owner_website_admin_marketing.sql`, applied live):**
  - Expanded `restaurant_ops.website_templates` with 4 basic designs (`Standard #1` classic, `Noir & Or`, `Fresh Market`, `Street Flame`) and added owner-editable columns (`tagline`, `accent_color`, `opening_hours`, `social_links`, `announcement_bar`, `announcement_active`, `seo_description`) on `public.restaurant_stores`.
  - Added tenant-isolated `public.restaurant_marketing_campaigns` table + RLS and SECURITY DEFINER RPCs (`restaurant_owner_website_templates`, `restaurant_owner_update_site`, `restaurant_owner_marketing_overview`, `restaurant_owner_save_campaign`, `restaurant_owner_delete_campaign`, `professional_owner_site_admin`, `my_websites`).
  - Relaxed `restaurant_ops.pro_sites` template constraint to `1..4` and extended `professional_site_editor` to accept `template_id`, `accent_color`, `tagline`, `announcement`, `announcement_active`, `seo_description`, `social_links`, and `campaigns`.
- **Web Portals (deployed to `/var/www/local_social_web/`, backup in `/home/deploy/backups/web_admin_20261225/`):**
  - Restaurant: added `site_admin.js` and `marketing_portal.js` tabs inside the POS header (`/pos`, `/admin`, `/admin?tab=design`, `/admin?tab=marketing`), 4 storefront themes in `storefront.css`/`storefront.js`, announcement bar, opening hours, social links, discounts synced to POS, campaign tracker, FR/EN social copy generator, and printable vector QR flyer (`qrcode-generator@1.4.4/+esm`).
  - Professional: added `professional_web/admin.js` (`/admin`), 4 design presets (`Editorial Classic`, `Modern Slate`, `Botanical Light`, `Bold Studio`), accent override, banner, social copy, campaigns, and printable QR flyer.
- **Allonssy App `1.3.4+12`:**
  - Added `MyWebsitesScreen` hub (`Profile Settings → My websites & marketing`) and 4-design/tagline/banner controls in `ProfessionalSiteEditor`.
  - Built & deployed Flutter Web `1.3.4+12` to `https://app.allonssy.com` (`version.json` & `app_version.json`).
  - Built signed Android release bundle (`app-release.aab`, `150.4 MB`) and released `1.3.4` (`versionCode=12`, FR/EN notes) to Google Play Console `production` track (commit `08692462056058317259`). Updated `app_version.json` `android` and `web` entries to `1.3.4` (`12`); `ios` remains `1.3.2` (`10`) until an iOS build is uploaded.

## 2026-12-25 | Shopify-Style Theme Studio, Commerce Growth Suite, Docs & iOS Parity

- **Theme Studio & Marketing Suite (`efd5d11`):**
  - Applied `20261225191500_shopify_design_marketing.sql` (6 presets incl. `Minimal Luxe` & `Ocean Fresh`, `theme_settings`, `sections_config`, `draft_design`, `published_history`, `marketing_config`, `restaurant_subscribers`, `restaurant_analytics_events`, `restaurant_public_subscribe`, `restaurant_public_track`, `restaurant_owner_save_design`, `restaurant_owner_marketing_suite`).
  - Deployed split-screen live Theme Studio (`site_admin.js`, `theme_defaults.js`), `storefront_enhancer.js`, upgraded `marketing_portal.js` (funnel, UTM, daily trend, CRM CSV, welcome popup, pixels), and `professional_web/admin.js`.
- **Commerce Growth Suite (`246a35c`):**
  - Applied `20261225193000_commerce_growth_suite.sql` (promo code rules + `restaurant_validate_promo` + `restaurant_pickup_submit_promo`, item badges/`is_featured`/`is_upsell`, `restaurant_loyalty_cards`, `restaurant_pages`, `restaurant_custom_domains`, `restaurant_email_broadcasts`, `unsubscribe_token`).
  - Deployed checkout promo input (`?promo=` auto-fill), cart upsells, full funnel revenue tracking (`add_to_cart`, `begin_checkout`, `order_complete`), Google Review CTA, auto Open-Now status, JSON-LD `Restaurant` schema, HTML5 drag-and-drop sections, real items inside Theme Studio preview, Product Feed CSV export, and `growth_tools.js`.
  - Installed `home-web` cron jobs for `scripts/dispatch_email_broadcasts.py` (`*/5 * * * *`) and `scripts/weekly_owner_digest.py` (`0 8 * * 1`), reading `RESEND_API_KEY` from env at runtime.
- **Docs & iOS Parity:**
  - Updated `AGENTS.md`, `PROJECT.md`, `DECISIONS.md` (`home-web`), `F:\Dev Projects\Allonssy\web\AGENTS.md`, and refreshed `Home-Web-Ops` snapshots. `NOTES.md` left untouched (read-only owner file).
  - Synced `ios/Runner.xcodeproj/project.pbxproj` `RunnerTests` versions to `1.3.4` (`12`) and added `.github/workflows/ios_build.yml` (`macos-latest` manual build). `web/app_version.json` keeps `ios: 1.3.2+10` until an iOS binary is uploaded to App Store Connect.
## 2026-12-26 | Market Readiness, `1.3.5+13` Prep, Hyper-Local Hub & Non-Food Growth Suite

- **Market Readiness & Compliance (`4f23e0e`, deployed live):**
  - Added `restaurant_web/src/consent_and_errors.js` with CNIL/GDPR equal-weight Accept/Refuse cookie consent bar (revocable footer `Cookies` button) and rate-limited self-hosted error reporting (`public.client_error_logs` + `public.report_client_error`).
  - Gated GA4, Meta Pixel, and newly wired TikTok Pixel (`ttq`) strictly behind explicit consent in `storefront_enhancer.js`, forwarding `add_to_cart`, `begin_checkout`, and `order_complete`.
  - Replaced runtime `cdn.tailwindcss.com` with compiled minified static `restaurant_web/src/tailwind.css` (`47.1 KB`), aligned `?v=market2` cache-busters across assets.
  - Applied `20261226220000_market_readiness_suite.sql`: pickup slot settings/RPC (`restaurant_get_pickup_slots`), token-gated order tracker (`restaurant_get_order_status`), `restaurant_pickup_submit_v2`, WhatsApp confirmation link, bulk menu importer (`restaurant_owner_bulk_import_menu`), operations settings (`restaurant_owner_update_operations`), and Stripe-ready Edge Functions (`stripe-checkout`, `stripe-webhook`, env-only keys, graceful `503 stripe_not_configured` until configured).
  - Added POS offline ticket queue + connectivity banner (`pos_view.js`), 5-step Merchant Launch Checklist (`site_admin.js`), bulk menu import + slots/Stripe/WhatsApp panel (`growth_tools.js`), accurate NF525/LNE status notice (`i18n.js`, `pos_view.js`), custom domain 24h activation note, `scripts/check_live_health.sh`, and `restaurant_web/tests/smoke_cdp.mjs`.
- **Feed Cold-Start & Release `1.3.5+13` Prep (`b4cca10`, `f30d21f`, `7af38c4`):**
  - Localized **`ACTU` / `NEWS`** and **`VOISIN` / `NEIGHBOUR`** badges and quick-filter chips across `post_model.dart`, `post_card.dart`, `feed_screen.dart`, and `app_localizations.dart`; added contextual push helper `requestPermissionAndSync()` in `push_notification_service.dart`.
  - Bumped app version to **`1.3.5+13`** (`pubspec.yaml`, `app_version.dart`, `ios/Runner.xcodeproj/project.pbxproj`, and Android/Web entries in `web/app_version.json`; iOS remains `1.3.2+10` until uploaded). Fixed 8 stale unaccented French assertions in `test/widget_test.dart` (`40/40` tests green).
  - Applied `20261226221000_legal_pages_and_retention.sql`: expanded `restaurant_pages_slug_check` (`privacy`, `terms`), seeded editable French **Mentions légales**, **Confidentialité (RGPD)**, and **CGV** templates with `[SIRET À COMPLÉTER]` placeholders, and added `prune_old_client_error_logs()`.
  - Scheduled `check_live_health.sh` (`*/15`) and daily error-log pruning (`03:30 UTC`). Verified DB backup integrity (`postgres.dump`, `sha256sum -c OK`, `1,607` TOC entries) and rolled-back E2E order drill.
- **Hyper-Local Hub (`c6e44ab`, `db52c48`):**
  - Applied `20261226223000_hyperlocal_hub.sql`: `local_alerts` (RER D/bus/roadworks/utilities/mairie/lost pet/urgent help), `local_events`, `local_event_rsvps`, and atomic `toggle_local_event_rsvp` (with explicit `REVOKE` of `anon` write privileges).
  - Built Flutter `LocalHubScreen` (`/local-hub`) with city filters, guest browsing, alert/event sheets, 1-tap RSVP, and feed shortcut.
- **Non-Food Growth Suite & Final Release Glue (`1209ee1`, `f2a3724`, `8779b9f`, `047a1ce`):**
  - Applied `20261226224500_nonfood_growth_suite.sql` & `20261226230000_glue_matchers_and_alerts.sql`: `pro_leads` + trust columns (`has_decennale`, `response_time_label`, `booking_enabled`), `saved_search_alerts`, automatic `price_drop` trigger (fixed `notifications_type_check` & hardened profile join), `gig_reviews`, `local_polls`/`options`/`votes`, `posts.featured_until`, `local_sponsors`, and `search_alert` notification type.
  - Deployed `professional_web/{site,admin}.js` with `#quote` live quote/booking form, trust badges, `Devis & RDV` inbox, and printable PDF `Devis / Facture` generator.
  - Added Flutter **Polls (`Sondages`)** 3rd tab on `LocalHubScreen`, **Saved Search Alerts** (`/search-alerts`), **Free / Giveaway (`Gratuit / Don`)** marketplace filter, **Safe Public Meetup** chat presets, and **Gig Reviews UI** on `gig_detail_screen.dart`.
  - Added `scripts/generate_weekend_guide.py` (Fri `08:00 UTC`), `scripts/match_search_alerts.py` (`*/10`), `scripts/dispatch_pro_lead_alerts.py` (`*/5`), and `.github/workflows/ci.yml`. All drills, `node --check`, `flutter analyze`, and `flutter test` (`40/40`) passed.
- **Live Release `1.3.5+13` (Flutter Web + Google Play Production, `2026-12-26`):**
  - Built and deployed **Flutter Web `1.3.5+13`** to `https://app.allonssy.com/` (preserved `restaurant_web/`, `professional_web/`, `merchants/`, `weekend_guide.json`, cron HTML); verified live `version.json` (`1.3.5` / `13`), `app_version.json`, `9/9` health checks, and `0` console/page errors in headless Chrome.
  - Built signed Android release bundle (`app-release.aab`, `152.4 MB`) and committed **`1.3.5 (versionCode=13)`** with FR/EN release notes to **Google Play Console `production` track** (edit `07133518195745228288`). Temporary signing files removed from `app/android/` automatically.
  - iOS remains `1.3.2+10` until signed/uploaded via `.github/workflows/ios_build.yml`.

## 2026-12-27 | Release `1.3.6+14`: Visible Local Hub, Flash Deals, Around Me Map, Local Groups, Badges & AI Listing Stub

- **Visibility fixes (`feed_screen.dart`, `marketplace_screen.dart`):** Wired unreachable `/local-hub` shortcut into desktop sidebar, mobile/narrow-web feed summary banner, and mobile floating bar; surfaced **Free / Giveaway** and **Search alerts** chips directly in the Marketplace top bar.
- **Additive DB migration (`20261227100000_community_engagement_suite.sql`, applied live on `home-web`):**
  - `local_flash_deals`, `local_flash_deal_claims`, and row-locked `claim_flash_deal(uuid)` RPC.
  - `local_groups`, `local_group_members`, `local_group_posts`, `create_local_group(...)`, and `toggle_local_group_membership(uuid)` (`6` starter community rooms seeded, no fake users).
  - `user_badges`, `get_user_badges(uuid)`, `refresh_my_badges()`, and `get_community_leaderboard(text)`.
  - `get_nearby_map_pins(text)` returning unified public pins (`176` live pins at launch).
- **New Flutter screens (`1.3.6+14`, `40/40` tests green, `flutter analyze` 0 issues):**
  - `/flash-deals` (`flash_deals_screen.dart`), `/map` (`neighborhood_map_screen.dart` via `flutter_map 8.4.0` + `latlong2 0.10.1`), `/groups` & `/groups/:id` (`groups_screen.dart`), `/badges` (`badges_screen.dart` + `neighbour_badges_row.dart` on profiles), and **AI Photo-to-Listing Fill** (`create_post_screen.dart` calling env-only `ai-listing-draft` stub with bilingual Quick Listing Templates fallback).
- **Cron verification (`2026-12-27`):** `live_health.log` OK (`200` + expected Stripe `503`), `error_prune.log` OK (`0` pruned), `search_alerts.log` OK, `pro_leads.log` OK; `weekend_guide.log` awaits first Friday `08:00 UTC` run.
- **Live Release `1.3.6+14` (`2026-12-27`):** Flutter Web deployed to `https://app.allonssy.com/` (`version.json` `1.3.6` / `14`, `9/9` health checks OK, preserved sub-apps & cron HTML); signed Android `app-release.aab` (`153.5 MB`) committed to Google Play `production` (`edit 10132998680816475156`).
- **POS Hotfix (`c044b8a`, `2026-12-27`):** Fixed two `ReferenceError` crashes introduced in `4f23e0e` / `f30d21f` that surfaced as `Erreur de connexion` when loading Royal Food POS and demo POS:
  - `restaurant_web/src/growth_tools.js`: replaced top-level `say(...)` calls inside `PAGE_SLUGS` with static bilingual labels.
  - `restaurant_web/src/pos_view.js`: declared missing `isOnline`, `offlinePendingCount`, `readOfflineQueue`, `writeOfflineQueue`, `online`/`offline` listeners, and idempotent `syncOfflineQueue()` (tracks `order_id` before inserting items to prevent duplicates).
  - Bumped POS import cache-busters to `?v=market3` (`index.html`, `main.js`, `templates.js`, `pos_view.js`, `site_admin.js`, `marketing_portal.js`), deployed those 7 files to `/var/www/local_social_web/restaurant_web/`, and verified `0` console/page errors via headless Chrome CDP on `web-preview.allonssy.com/pos?template=1`, `royalfood.allonssy.com/pos`, and `royalfood.allonssy.com/`.

## 2026-12-28 | Security Hardening, Supabase RLS, `profiles` Trigger & GCP API Keys

- **Edge Functions & static HTML (`6fbeea0`, `c2642e6`):** Restricted CORS on `admin-user-auth`, `ai-listing-draft`, `push-dispatch`, and `stripe-checkout` to explicit `allonssy.com` / localhost allowlists (removed Kong wildcard `cors` plugin on `functions-v1`); switched `push-dispatch` secret check to constant-time comparison; replaced `tagsEl.innerHTML = ""` with `textContent` in `web/accueil.html`; added `rel="noopener noreferrer"` to `target="_blank"` links; synced `{accueil,go,plan}.html` into `/var/www/local_social_web/` (`200 OK`, SHA-256 verified, backups in `/tmp/allonssy-html-backup-20261228/`).
- **Supabase RLS & `profiles` escalation fix (`39273f6`):** Enabled RLS on `finops_leads` (`INSERT`-only policy; reads/updates/deletes revoked), `v_post_id`, and `v_user_id` (all client grants revoked) → `59/59` `public` tables now have RLS ON. Added `SECURITY INVOKER` trigger `trg_protect_profile_admin_fields` blocking client edits to `is_admin`, `claim_token`, and (for non-admins) `is_disabled`/`is_official_bot`/`claimed_at`/`restaurant_store_id`; revoked `DELETE, TRUNCATE, REFERENCES, TRIGGER` from `anon`/`authenticated`; added explicit `WITH CHECK (auth.uid() = id)` on profile updates. Verified via rolled-back `SET LOCAL ROLE authenticated` negative test.
- **GCP API keys (`project: allonssy`):** Locked `Allonssy Android` (`4b607302-...`) to `com.allonssy.app` + 3 active SHA-1s (`bbe5b1...`, `9d72ef...`, debug `e31709...`) and trimmed `27 → 8` Firebase APIs; added `app.allonssy.com/*` + `*.allonssy.com/*` referrers to `New Browser key` (`234152d8-...`); trimmed `Allonssy Web` (`341dc2c8-...`) `27 → 8` Firebase APIs; soft-deleted unused `New Android key` (`d5a32030-...`). All 10 other GCP projects audited (`CLEAN`).
- **Automated monitoring:** Added to `F:\Dev Projects\Run Security Audit.bat` + daily `08:30` Windows task `SecurityAudit-Daily-Quick` (`check_gcp_api_keys.py` + `security_audit.py` + `security_allowlist.json` + Supabase RLS; verified `17/17 CLEAN`, `48.8s`, `$0` cloud tokens).
- **Next for `1.3.7+15`:** Replace `.from('profiles').select('*')` in `profile_detail_screen.dart:1977` with explicit public columns, then revoke column-level `SELECT (email, claim_token)` from `anon`/`authenticated`.
- **Live Release `1.3.7+15` (`2026-12-28`, `289a5ee`):** Built & deployed Flutter Web **`1.3.7+15`** to `https://app.allonssy.com/` (`version.json` `1.3.7` / `15`, `app_version.json` updated, `9/9` live health checks OK, `restaurant_web/` + `professional_web/` + cron HTML preserved, `firebase-messaging-sw.js` aligned to `Allonssy Web` `341dc2c8-...`). Passed **`40/40` Flutter tests** and **`flutter analyze` (`0` issues)**. Built signed Android `app-release.aab` (`153.5 MB`) and committed **`1.3.7 (versionCode=15)`** to **Google Play Console `production` track** (edit **`10682674081449345817`**, `sha256: 0aa3df80a9428e19...`). Temp signing files deleted automatically. *Column-level `REVOKE SELECT (email, claim_token)` applied live (`20261228091500_revoke_profiles_email_claim_token.sql`; PostgREST returns `401` on `email` and `claim_token`, `200` on public fields).*
- **Secret-scanning closeout (`2026-12-28`, `83e510f`, `7e6ff14`, `d466dd0`):** Removed hardcoded `AIza...` `defaultValue` from `lib/core/config/firebase_web_config.dart` (`83e510f`; injected via `--dart-define` in `build_web.sh`); removed tracked `.gemini/settings.json` containing old pre-migration Supabase Cloud PAT (`7e6ff14`) and deleted untracked `supabase/.env.local` + `supabase/.temp/` on `home-web` (`HOMEWEB_SBP_CLEAN`, `LOCAL_SBP_HITS: NONE`). Owner revoked the old Supabase PAT (zero live apps use Supabase Cloud — all use self-hosted `https://supabase.allonssy.com`) and closed all 4 GitHub Secret Scanning alerts. Added mandatory AI CLI config / PAT / `defaultValue` rule to `NOTES.md` across all projects (`d466dd0`) and upgraded `security_audit.py` + `ShSecAuditQ36` (`GIT-AI-CLI-CONFIG-TRACKED`, `SEC-SUPABASE-PAT`, `SEC-VERCEL-TOKEN`, `SEC-CLOUDFLARE-TOKEN`).
