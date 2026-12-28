# Allonssy engineering guide

Read [permanent rules](NOTES.md) first, then [product scope](PROJECT.md) and the latest [changes](DECISIONS.md). Preserve manual notes. Update product and engineering guides on request.

## Follow a resident or merchant action

**Workspace split (2026-12-24):**
- **`home-web:/home/deploy/projects/allonssy/`** is the full **server-only Git repo** (`git@github-push:kashif-malik12/Allonssy.git`, `main`) for all non-Flutter components: `restaurant_web/`, `professional_web/`, `supabase/`, `muse/`, `marketing/`, `docs/`, `play_store_assets/`, and `output/` / `backups_external/`.
- **`F:\Dev Projects\Allonssy\web\`** holds **only a lightweight `AGENTS.md` pointer** to this server repo (all 4 canonical docs live here on `home-web`).
- **`F:\Dev Projects\Allonssy\app\`** is the **Flutter app checkout** (Git sparse-checkout `--no-cone`: `lib/`, `android/`, `ios/`, `linux/`, `macos/`, `windows/`, `web/`, `assets/`, `test/`, `scripts/` for `build_web.sh`, plus root config files).

`lib/app/router.dart` separates guest browsing, authentication, onboarding and admin routes. Follow a public listing into `lib/screens/` and `lib/services/post_service.dart`. Check `lib/features/chat`, `report_service.dart` and `user_block_service.dart` before changing contact or moderation behavior. Review Supabase policies and the relevant migration on `home-web` alongside any Flutter change.

`web/accueil.html`, `web/go.html` and `web/merchants/index.html` lead into the app. Professional sites use `home-web:/home/deploy/projects/allonssy/professional_web/{site,client,themes}.js` (published to `/var/www/local_social_web/professional_web`). Restaurant sites use `home-web:/home/deploy/projects/allonssy/restaurant_web/src/{main,storefront,menu_view,pos_view,supabase}.js` (published to `/var/www/local_social_web/restaurant_web`). Trace tenant selection and privileges before touching a menu, private session or POS. Exercise two different stores and a guest URL in a test environment.

`home-web:/home/deploy/projects/allonssy` is separate from `/var/www/local_social_web` (the live web root). Always deploy only the specific changed files into `/var/www/local_social_web/restaurant_web` or run `scripts/build_web.sh --deploy` for Flutter Web. `web/plan.html` is a marketing plan. Cross-check scheduled actions against active jobs before making operational claims.

## Tech Stack & Live Infrastructure (`home-web` / `web-hosting-01`)
- **Frontend (App + Main Web):** Flutter 3.x / Dart (`^3.10.3`), Riverpod (`^2.5.1`), GoRouter (`^14.2.0`, `StatefulShellRoute.indexedStack`), `supabase_flutter` (`^2.6.0`), `firebase_core` / `firebase_messaging`, `flutter_local_notifications`, `google_sign_in`, `video_player`, `youtube_player_iframe`, `ffmpeg_kit_flutter_new`, `flutter_image_compress`, `emoji_picker_flutter`.
- **Web Storefronts / POS (Synced from `home-web` on `2026-12-21`):**
  - `restaurant_web/` — Vite (`^6.2.0`) + `@supabase/supabase-js` (`^2.49.1`) multi-tenant Restaurant storefront & POS (`base: './'`, `dist/`, `.pos-build/`, `public/`, `src/`). Supports tenant subdomains (`*.allonssy.com`) and isolated demo previews (`web-preview.allonssy.com`, `pos-preview.allonssy.com` with paired `#demo=` and `#guest=` links).
  - `professional_web/` — Multi-tenant Professional website editor & public client portal (`pro-*.allonssy.com`, demo `pro-preview.allonssy.com`).
  - `web/` — Main Flutter web shell plus `accueil.html` (marketing landing page), `merchants/index.html` (merchant onboarding page), `go.html`, `plan.html`, `app_version.json`, `flutter_bootstrap.js`, `quartier/` images, and `.well-known/` (`assetlinks.json`, `apple-app-site-association`).
- **Backend:** Self-hosted Supabase on Hyper-V VM **`web-hosting-01`** (SSH alias `home-web`, behind Cloudflare Tunnel + `host-caddy`; legacy IONOS `87.106.13.170` is decommissioned).
  - PostgreSQL + RLS + PostgREST (`NOTIFY pgrst, 'reload schema';`) + Realtime + Storage (`avatars`, `post-images`, POS bucket).
  - **Deno Edge Functions (`supabase/functions/`):** `push-dispatch` (FCM HTTP v1), `admin-delete-user`, `admin-user-auth` (the two admin functions set `verify_jwt = false` in `supabase/config.toml`).
- **Auxiliary Services (Synced from `home-web`):**
  - `muse/` — Private Allonssy MCP connector (`allonssy-muse` Docker service on `127.0.0.1:18749`, `supabase_default` network, read-only container). Exposes rate-limited editorial, local-service, directory-listing, and engagement tools for designated editorial profiles (`ris-orangis-infos`, `sortir-ris-orangis`, `evry-infos`, `grigny-infos`, `essonne-infos`).
  - `marketing/` — Automated video generator (`auto_video_generator.py`), daily email dispatcher (`daily_email_dispatcher.py`), screenshot generator, and campaign kill-switch service (`allonssy-campaign` PHP container on `127.0.0.1:18747`, gated by `.campaign/enabled` via `marketing/run-campaign`). Daily growth schedule moved from GitHub Actions to VPS crontab (`09:00 UTC`); `.github/workflows/daily_marketing.yml` remains for manual `workflow_dispatch` runs.
- **Public Ingress:**
  - `app.allonssy.com` → `home-web:/var/www/local_social_web` (**NEVER wipe `/var/www/local_social_web/*`** — it also contains cron-generated HTML, `restaurant_web/`, `merchants/`, reels, `.well-known/`!)
  - `royalfood.allonssy.com`, `*.allonssy.com` → `/var/www/local_social_web/restaurant_web`
  - `supabase.allonssy.com` → `supabase-kong` (`127.0.0.1:8000`)
  - Crawler OpenGraph previews → `/home/deploy/bin/seo_prerender.py` (`127.0.0.1:8088`)
- **Control Room Docs:** `F:\Dev Projects\Home-Web-Ops\AGENTS.md` (read before server/Caddy/Docker changes).

## Codebase Map
- `lib/main.dart`, `lib/app/` — App entry, MaterialApp themes, `router.dart` (GoRouter + auth/onboarding/admin guards + slug UUID extraction), `chat_singletons.dart`, `go_router_refresh_stream.dart`.
- `lib/core/` — Auth (`release_auth_storage*.dart`), config (`app_version.dart`, `firebase_web_config.dart`, untracked `env.dart`), localization (`app_language.dart`, `app_locale_controller.dart`, `app_localizations.dart`, `browser_language*.dart`), platform helpers (image/video/info IO & web stubs), categories (`business`, `food`, `market`, `restaurant`, `service`), `item_condition.dart`, `post_types.dart`, `create_post_launcher.dart`, `youtube_utils.dart`.
- `lib/features/`
  - `auth/` — Login, register, forgot/reset password.
  - `chat/` — 1-on-1 chat, offer negotiations, attachments, message codec, read/unread badges.
  - `home/` — Home wrapper.
  - `moderation/` — `admin_review_screen.dart` (**11 tabs:** Real users, Restaurants, Professionals, Dashboard, All profiles, Marketplace, Gigs, Food Ads, Push, Reports, Banned), `admin_directory.dart`, `admin_overview.dart`, `marketplace_console.dart`, `professional_console.dart`, `professional_site_editor.dart`, `restaurant_console.dart`, `admin_access_provider.dart`.
  - `notifications/` — Unread notification counter provider.
  - `profile/` — Complete profile, feed filter setup, detail, follow list/requests, managed ads, settings, `my_websites_screen.dart` (unified Website Admin/Marketing/POS hub).
- `lib/models/` — `post_model.dart`, `notification_model.dart`, `portfolio_item.dart`.
- `lib/screens/`, `lib/services/`, `lib/widgets/` — Feed (radius/following/trending/public + vertical video/quick camera), Marketplace, Saved listings, Gigs, Foods, Restaurants, Businesses directory, Search, Comments, Notifications, Feedback, Legal/Privacy/Terms/Child Safety/Delete Account, Deep linking, Push notifications, Presence, Media compression, Mentions, Reactions, Reports/Blocks.
- `restaurant_web/` — Routes `/`, `/pos`, `/admin`, `/admin?tab=design`, `/admin?tab=marketing`. `src/` (`main.js`, `menu_view.js`, `pos_view.js`, `storefront.js`/`.css`, `storefront_enhancer.js`, `theme_defaults.js`, `site_admin.js`, `marketing_portal.js`, `growth_tools.js`, `templates.js`, `variant_tiles.js`, `demo_pair.js`, `demo_catalog.js`, `private_test.js`, `preview.js`, `admin_session.js`, `code_session.js`, `catalog_sort.js`, `i18n.js`, `sound.js`, `supabase.js`), `public/` (manifests + preserved `docs/dossier_technique.md`), `dist/`, `.pos-build/`.
- `professional_web/` — Routes `/`, `/admin` (6-theme live studio, UTM/QR, GA4/Meta pixels). `index.html`, `site.js`, `admin.js`, `site.css`, `themes.js`, `client.js`.
- `muse/` — `server.py`, `compose.yaml`, `Dockerfile`, `schema.sql`, `contributors.sql`, `app_contributions.sql`, `smoke.sh`, `superi.html`.
- `marketing/` — `auto_video_generator.py`, `daily_email_dispatcher.py`, `generate_screenshots.py`, `campaign.php`, `compose.campaign.yaml`, `run-campaign`, `requirements.txt`.
- `docs/` — Static GitHub Pages creator/video assets (`index.html`, `creator.html`, `videos/Allonssy_Video_Day1..7.mp4`).
- `supabase/` — **65 timestamped migrations** in `supabase/migrations/` (through `20261225193000_commerce_growth_suite.sql`), 3 Edge Functions (`push-dispatch`, `admin-delete-user`, `admin-user-auth`), `config.toml`, and baseline/patch SQL scripts.
- `test/` — **11 test files:** `my_websites_screen_test.dart`, `admin_directory_test.dart`, `admin_overview_test.dart`, `marketplace_console_test.dart`, `professional_console_test.dart`, `professional_demo_test.dart`, `professional_preview.mjs`, `professional_site_editor_test.dart`, `professional_site_test.dart`, `restaurant_console_test.dart`, `widget_test.dart`.
- `scripts/` — `build_web.sh`, `retire_flutter_worker.js`, `backup_supabase_vps.sh`, `backup_to_cloudflare_r2.sh`, `backup_to_github_vault.sh`, `sync_backups_from_vps.ps1`, `dispatch_email_broadcasts.py` (cron `*/5 * * * *`), `weekly_owner_digest.py` (cron `0 8 * * 1`), `seo_prerender.py`, `generate_seo_sitemap.py`, `generate_news_portal.py`, `generate_growth_stats.py`, `generate_daily_reel.py`, `daily_executive_summary.py`, `daily_server_summary.py`, `daily_post_publisher.py`, `daily_social_growth_dispatcher.py`, `live_news_publisher.py`, `meta_auto_publisher.py`, `tiktok_buffer_publisher.py`, `notify_new_posts.py`, `monitor_vps_health.sh`, `critical_server_alert.py`, `audit_and_polish_catalog.py`, `test_trust_safety.py`, `supabase-cli.ps1`, `Caddyfile.vps`, `install_rclone.sh`, `seeding/`.
- `backups_external/` (gitignored) — Legal/NF525 French POS fiscal archives (`fiscal_archives/2026-11/`, `DOSSIER_TECHNIQUE_CONFORMITE_POS.md` — **DO NOT DELETE**), `latest/` DB/config/storage dump, and synced `tradister/` folders.

## Critical Engineering & Release Rules
- **Git & Deploy Workflow:** Work and verify in `F:\Dev Projects\Allonssy\` first. Push to `main` and deploy to `home-web` only when explicitly ready.
- **Navigation:** The 4 main tabs (**Feed, Search, Chat, Notifications**) use `StatefulShellRoute.indexedStack` — switch tabs with `context.go('/...')`, **never** `context.push()`. Push detail screens onto the root navigator.
- **Android Build & Camera/Gallery:**
  - Must use native `MethodChannel` (`com.local_social/camera`) in `MainActivity.kt` (avoids R8 plugin crashes). Keep ProGuard rules in `android/app/proguard-rules.pro`.
  - `android/app/build.gradle.kts` uses Java 17 + core library desugaring (`desugar_jdk_libs:2.1.5`), `isMinifyEnabled = true`, `isShrinkResources = true`, and Flutter-managed SDK/version fields.
- **Web Build & Service Worker:**
  - **Never** run raw `flutter build web` (it skips FCM web key injection and worker retirement). Always use:
    ```bash
    bash scripts/build_web.sh          # Local build only
    bash scripts/build_web.sh --deploy # Build + deploy to home-web (after testing)
    ```
  - `web/flutter_bootstrap.js` intentionally avoids registering a Flutter service worker so Firebase Messaging owns the root SW scope; `build_web.sh` copies `scripts/retire_flutter_worker.js` to `build/web/flutter_service_worker.js` to unregister stale client caches, and copies `web/.well-known/`.
- **Restaurant Web:** Deploy only specific built files into `/var/www/local_social_web/restaurant_web` — never wipe sibling cron HTML or uploads.
- **iOS CI Build:** `.github/workflows/ios_build.yml` (`workflow_dispatch` on `macos-latest`) builds unsigned IPA artifacts from `1.3.4+12` when `IOS_ENV_DART` (and `IOS_GOOGLE_SERVICE_INFO_PLIST` for Firebase) are set in GitHub Secrets.
- **Email Routing (Cloudflare):** `@allonssy.com` forwards to `ali.kashifmalik@gmail.com`. Always test inbound email from an **external sender** (Gmail deduplicates self-sent messages).
- **Android Signing Vault (Windows only):** `F:\Dev Projects\zRelease Keys\Allonssy\` (upload keystore, `key.properties`, Firebase Admin JSON) and `F:\Dev Projects\zRelease Keys\allonssy-play-publisher.json`. Never commit or copy to `home-web`.
- **Offsite Backups:** `scripts/backup_to_github_vault.sh` pushes sanitized archives to `tradister-allonssy-bacakups` (excludes `.env*`, secrets PHP, keys, certs, `credentials*.json`). Pull locally with `scripts/sync_backups_from_vps.ps1` (targets `home-web`).
## Latest Components & Verification (2026-12-27)
- **App version:** `1.3.6+14` (`pubspec.yaml`, `lib/core/config/app_version.dart`, `web/app_version.json` Android/Web; iOS `1.3.2+10`).
- **New Flutter screens/features:** `lib/screens/local_hub_screen.dart` (`/local-hub`: Alerts, Events, Polls), `lib/screens/search_alerts_screen.dart` (`/search-alerts`), `ACTU`/`VOISIN` badges & filters (`post_model.dart`, `post_card.dart`, `feed_screen.dart`), Free/Don filter (`marketplace_screen.dart`), Safe Meetup presets (`offer_chat_screen.dart`), Gig Reviews UI (`gig_detail_screen.dart`), contextual push helper (`push_notification_service.dart`).
- **New `restaurant_web/` modules:** `src/consent_and_errors.js` (CNIL consent + `report_client_error`), compiled static `src/tailwind.css` (`cdn.tailwindcss.com` removed), `tests/smoke_cdp.mjs`. POS remains web-only (`pos_view.js`, `?v=market3` chain live after `c044b8a` fix, opened via `url_launcher` from app); Seiko RP-D10 prints via OS driver / `window.print()`.
- **Upgraded `professional_web/`:** `#quote` live quote/booking form + trust badges (`site.js`), `Devis & RDV` leads inbox + PDF `Devis/Facture` generator (`admin.js`).
- **New Supabase migrations (`2026-12-26`):** `20261226220000_market_readiness_suite.sql`, `20261226221000_legal_pages_and_retention.sql`, `20261226223000_hyperlocal_hub.sql`, `20261226224500_nonfood_growth_suite.sql`, `20261226230000_glue_matchers_and_alerts.sql`.
- **New Edge Functions:** `stripe-checkout`, `stripe-webhook` (env-only secrets; returns `503 stripe_not_configured` until set).
- **New Cron Scripts & CI:** `scripts/check_live_health.sh` (`*/15`), `prune_old_client_error_logs()` (`03:30 UTC`), `scripts/generate_weekend_guide.py` (Fri `08:00 UTC`), `scripts/match_search_alerts.py` (`*/10`), `scripts/dispatch_pro_lead_alerts.py` (`*/5`), `.github/workflows/ci.yml`.

- **Security Audit (Windows, read-only, `$0` tokens):** Run `F:\Dev Projects\Run Security Audit.bat` (script `Automation n8n\scripts\run-all-security-audits.ps1`; daily task `SecurityAudit-Daily-Quick` at `08:30`; report `Automation n8n\reports\security-summary-latest.html`).
