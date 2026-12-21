# Allonssy (`local_social`) — Single Source of Truth (`AGENTS.md`)

> **STRICT RULE FOR ALL AI MODELS (Antigravity, Codex, Claude, Gemini, etc.):**
> - **Use ONLY `AGENTS.md`** for all project instructions, architecture, plans, notes, and updates.
> - **Do NOT create any new `.md` files** in this repository (`NOTES.md` is only the pointer/rules file).
> - **Local-first workflow (Git + Deploy):** Make and verify all updates locally in `F:\Dev Projects\Allonssy\` first. Do **not** push to `main` or deploy to `home-web` until tested and explicitly approved.

**Last updated:** `2026-12-21` · **Version:** `1.3.3+11` · **Local root:** `F:\Dev Projects\Allonssy\` · **GitHub:** `https://github.com/kashif-malik12/Allonssy.git` (`main`) · **Status:** **LIVE (App + Web)**

---

## 1. Project Overview
- **App Name:** **Allonssy** (internal package: `local_social`, Android bundle/namespace: `com.allonssy.app`)
- **Concept:** Hyperlocal community social network, zero-commission marketplace, local service/gig directory, food ads, and multi-tenant restaurant/professional web storefronts & POS (centered on Grand Paris Sud: Ris-Orangis, Évry, Grigny).
- **Platforms:**
  - **Android** (`com.allonssy.app`, Google Play; `version: 1.3.3+11` in `pubspec.yaml` & `lib/core/config/app_version.dart`).
  - **Web** (`https://app.allonssy.com`, `https://royalfood.allonssy.com`, `https://*.allonssy.com`, `https://pro-*.allonssy.com`).
  - **iOS** (prepared; `web/.well-known/apple-app-site-association` present).
- **Access Model:** Supports **guest browsing** for public routes (`/feed`, `/search`, `/marketplace`, `/gigs`, `/restaurants`, `/businesses`, `/foods`, `/p/:id`, `/post/:id` and SEO aliases `/actu/`, `/bonplan/`, `/entraide/`) plus authenticated onboarding (`/complete-profile` → `/feed-setup`) and admin routes (`/adminlive`, `/admin/review`, gated by `profiles.is_admin = true`).
- **Languages:** Bilingual **French (`fr`)** (default) and **English (`en`)** via `lib/core/localization/app_locale_controller.dart`, `app_localizations.dart`, and `browser_language*.dart`.
- **Operating Entity:** Tradister SASU (France).

---

## 2. Tech Stack & Live Infrastructure (`home-web` / `web-hosting-01`)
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

---

## 3. Codebase Map
- `lib/main.dart`, `lib/app/` — App entry, MaterialApp themes, `router.dart` (GoRouter + auth/onboarding/admin guards + slug UUID extraction), `chat_singletons.dart`, `go_router_refresh_stream.dart`.
- `lib/core/` — Auth (`release_auth_storage*.dart`), config (`app_version.dart`, `firebase_web_config.dart`, untracked `env.dart`), localization (`app_language.dart`, `app_locale_controller.dart`, `app_localizations.dart`, `browser_language*.dart`), platform helpers (image/video/info IO & web stubs), categories (`business`, `food`, `market`, `restaurant`, `service`), `item_condition.dart`, `post_types.dart`, `create_post_launcher.dart`, `youtube_utils.dart`.
- `lib/features/`
  - `auth/` — Login, register, forgot/reset password.
  - `chat/` — 1-on-1 chat, offer negotiations, attachments, message codec, read/unread badges.
  - `home/` — Home wrapper.
  - `moderation/` — `admin_review_screen.dart` (**11 tabs:** Real users, Restaurants, Professionals, Dashboard, All profiles, Marketplace, Gigs, Food Ads, Push, Reports, Banned), `admin_directory.dart`, `admin_overview.dart`, `marketplace_console.dart`, `professional_console.dart`, `professional_site_editor.dart`, `restaurant_console.dart`, `admin_access_provider.dart`.
  - `notifications/` — Unread notification counter provider.
  - `profile/` — Complete profile, feed filter setup, detail, follow list/requests, managed ads, settings.
- `lib/models/` — `post_model.dart`, `notification_model.dart`, `portfolio_item.dart`.
- `lib/screens/`, `lib/services/`, `lib/widgets/` — Feed (radius/following/trending/public + vertical video/quick camera), Marketplace, Saved listings, Gigs, Foods, Restaurants, Businesses directory, Search, Comments, Notifications, Feedback, Legal/Privacy/Terms/Child Safety/Delete Account, Deep linking, Push notifications, Presence, Media compression, Mentions, Reactions, Reports/Blocks.
- `restaurant_web/` — `src/` (`main.js`, `menu_view.js`, `pos_view.js`, `storefront.js`/`.css`, `templates.js`, `variant_tiles.js`, `demo_pair.js`, `demo_catalog.js`, `private_test.js`, `preview.js`, `admin_session.js`, `code_session.js`, `catalog_sort.js`, `i18n.js`, `sound.js`, `supabase.js`), `public/` (manifests + preserved `docs/dossier_technique.md`), `dist/`, `.pos-build/`.
- `professional_web/` — `index.html`, `site.js`, `site.css`, `themes.js`, `client.js`.
- `muse/` — `server.py`, `compose.yaml`, `Dockerfile`, `schema.sql`, `contributors.sql`, `app_contributions.sql`, `smoke.sh`, `superi.html`.
- `marketing/` — `auto_video_generator.py`, `daily_email_dispatcher.py`, `generate_screenshots.py`, `campaign.php`, `compose.campaign.yaml`, `run-campaign`, `requirements.txt`.
- `docs/` — Static GitHub Pages creator/video assets (`index.html`, `creator.html`, `videos/Allonssy_Video_Day1..7.mp4`).
- `supabase/` — **62 timestamped migrations** in `supabase/migrations/` (through `20261219200000_restaurant_demo_guests.sql`), 3 Edge Functions (`push-dispatch`, `admin-delete-user`, `admin-user-auth`), `config.toml`, and baseline/patch SQL scripts.
- `test/` — **10 test files:** `admin_directory_test.dart`, `admin_overview_test.dart`, `marketplace_console_test.dart`, `professional_console_test.dart`, `professional_demo_test.dart`, `professional_preview.mjs`, `professional_site_editor_test.dart`, `professional_site_test.dart`, `restaurant_console_test.dart`, `widget_test.dart`.
- `scripts/` — `build_web.sh`, `retire_flutter_worker.js`, `backup_supabase_vps.sh`, `backup_to_cloudflare_r2.sh`, `backup_to_github_vault.sh`, `sync_backups_from_vps.ps1`, `seo_prerender.py`, `generate_seo_sitemap.py`, `generate_news_portal.py`, `generate_growth_stats.py`, `generate_daily_reel.py`, `daily_executive_summary.py`, `daily_server_summary.py`, `daily_post_publisher.py`, `daily_social_growth_dispatcher.py`, `live_news_publisher.py`, `meta_auto_publisher.py`, `tiktok_buffer_publisher.py`, `notify_new_posts.py`, `monitor_vps_health.sh`, `critical_server_alert.py`, `audit_and_polish_catalog.py`, `test_trust_safety.py`, `supabase-cli.ps1`, `Caddyfile.vps`, `install_rclone.sh`, `seeding/`.
- `backups_external/` (gitignored) — Legal/NF525 French POS fiscal archives (`fiscal_archives/2026-11/`, `DOSSIER_TECHNIQUE_CONFORMITE_POS.md` — **DO NOT DELETE**), `latest/` DB/config/storage dump, and synced `tradister/` folders.

---

## 4. Critical Engineering & Release Rules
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
- **Email Routing (Cloudflare):** `@allonssy.com` forwards to `ali.kashifmalik@gmail.com`. Always test inbound email from an **external sender** (Gmail deduplicates self-sent messages).
- **Android Signing Vault (Windows only):** `F:\Dev Projects\zRelease Keys\Allonssy\` (upload keystore, `key.properties`, Firebase Admin JSON) and `F:\Dev Projects\zRelease Keys\allonssy-play-publisher.json`. Never commit or copy to `home-web`.
- **Offsite Backups:** `scripts/backup_to_github_vault.sh` pushes sanitized archives to `tradister-allonssy-bacakups` (excludes `.env*`, secrets PHP, keys, certs, `credentials*.json`). Pull locally with `scripts/sync_backups_from_vps.ps1` (targets `home-web`).

---

## 5. Secrets Zero-Leakage Policy (CRITICAL)
- Never commit or hardcode API keys, tokens, passwords, or `.env*` files.
- Untracked/gitignored secret & local-only paths: `lib/core/config/env.dart`, `.env`, `.env.*`, `.env.local`, `supabase/.env.local`, `scripts/.env.local`, `android/app/google-services.json`, `ios/Runner/GoogleService-Info.plist`, `web/firebase-messaging-sw.js`, `android/key.properties`, `android/*.jks`, `android/*.keystore`, `backups_external/`, `*.dump`, `marketing/.campaign/`.
- Always verify `git diff --staged` before committing or pushing.
- Historical `.md` docs removed on `2026-12-21` (commit `48af56e`) remain recoverable in Git history; `backups_external/fiscal_archives/DOSSIER_TECHNIQUE_CONFORMITE_POS.md`, `restaurant_web/.../dossier_technique.md`, and symlinked `.claude/` worktree files were intentionally preserved.

---

## 6. Current Project Status & Maintenance Backlog (`2026-12-21`)
- **Live & Synced:** VM code (`restaurant_web/`, `professional_web/`, `muse/`, `marketing/`, `supabase/migrations/` through `20261219200000`, Flutter admin/moderation/i18n updates) was synced locally on `2026-12-21` (`48af56e`), control-room path updated to `Home-Web-Ops` (`9d6e709`), and 4 newer live ops scripts from `home-web:/home/deploy/bin/` (`backup_supabase_vps.sh`, `backup_to_cloudflare_r2.sh`, `critical_server_alert.py`, `daily_server_summary.py`) were synced into `scripts/` (`e4792e7`).
- **Completed Maintenance (`2026-12-21`):**
  - Git remote URL updated to `https://github.com/kashif-malik12/Allonssy.git`.
  - Local backups refreshed from `home-web` via `scripts/sync_backups_from_vps.ps1` (fixed trailing-backslash `scp` bug): `backups_external/latest/manifest.txt` is now **`2026-12-21T03-15-01Z`** (`web-hosting-01`), `fiscal_archives/2026-12/` synced through `2026-12-21T03-15-01Z`, and `backups_external/tradister/{compte,plan}` synced (`compte/backups/evidence-review.json` skipped due to remote `Permission denied`).
- **Live Verification (`home-web`, `2026-12-21`):** `/var/www/local_social_web/{restaurant_web/src,professional_web,accueil.html,app_version.json,merchants/index.html}` and all 3 Supabase Edge Functions (`push-dispatch`, `admin-delete-user`, `admin-user-auth`) match local `main`. `/home/deploy/projects/allonssy/` has older copies of several files than local `main` (expected — GitHub `main` is source of truth).
- **Known Drift / Cleanup Items (non-blocking):**
  - `home-web:/home/deploy/bin/seo_prerender.py` is **older** than local `scripts/seo_prerender.py` (lacks JSON-LD/sitemap/robots and contains a hardcoded fallback anon JWT) — do not overwrite local with the VM copy; consider redeploying the env-driven local version when updating `seo_prerender`.
  - `home-web:/home/deploy/bin/audit_and_polish_catalog.py` is slightly older than local (missing `auto_sync_disabled` and `restaurant_store_id IS NULL` guards).
  - `web/app_version.json` intentionally keeps **`web: 1.3.3+11`** while **`android` and `ios` stay at `1.3.2` build `10`** (because `AppUpdateService` reads it live — bump mobile entries only once `1.3.3+11` is published to Google Play / App Store).
  - Local git branch `worktree-agent-a53c81ca` (`b080fb6`) is behind `main` (can be pruned once confirmed unneeded).
  - Uncommitted/local scratch artifacts in root (`flutter_01..06.log`, `flutter_01.png`, `analyze_output.txt`, `web_build.log`) — ignored or clean up as needed.
