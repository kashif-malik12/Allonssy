# Allonssy (`local_social`) — Single Source of Truth (`AGENTS.md`)

> **STRICT RULE FOR ALL AI MODELS (Antigravity, Codex, Claude, Gemini, etc.):**
> - **Use ONLY `AGENTS.md`** for all project instructions, architecture, plans, notes, and updates.
> - **Do NOT create any new `.md` files** in this repository (`NOTES.md` is only the pointer to this file).
> - **Local-first workflow:** Develop and test locally in `F:\Dev Projects\Allonssy\`. Only deploy to `home-web` after testing.

**Last updated:** `2026-12-21` · **Local root:** `F:\Dev Projects\Allonssy\` · **GitHub:** `https://github.com/kashif-malik12/allonssy.git` (`main`) · **Status:** **LIVE (App + Web)**

---

## 1. Project Overview
- **App Name:** **Allonssy** (internal package: `local_social`, Android bundle: `com.allonssy.app`)
- **Concept:** Hyperlocal community social network, marketplace, local service/gig directory, and multi-tenant restaurant/professional web storefronts & POS.
- **Platforms:** Android (Google Play), Web (`https://app.allonssy.com`, `https://royalfood.allonssy.com`, `https://*.allonssy.com`), and iOS (prepared).
- **Languages:** Bilingual **French (`fr`)** (default) and **English (`en`)** via `lib/core/localization/app_locale_controller.dart` and `browser_language*.dart`.
- **Operating Entity:** Tradister SASU (France).

---

## 2. Tech Stack & Live Infrastructure (`home-web` / `web-hosting-01`)
- **Frontend (App + Main Web):** Flutter 3.x / Dart (`^3.10.3`), Riverpod (`^2.5.1`), GoRouter (`^14.2.0`, `StatefulShellRoute.indexedStack`), `video_player`, `ffmpeg_kit_flutter_new`.
- **Web Storefronts / POS (Synced from `home-web` on `2026-12-21`):**
  - `restaurant_web/` — Vite/JS multi-tenant Restaurant POS & storefront (`dist/`, `.pos-build/`, `public/`, `src/`).
  - `professional_web/` — Professional site editor & client portal (`index.html`, `site.js`, `site.css`, `themes.js`, `client.js`).
  - `web/merchants/index.html` — Merchant portal web page.
- **Backend:** Self-hosted Supabase on Hyper-V VM **`web-hosting-01`** (SSH alias `home-web`, behind Cloudflare Tunnel + `host-caddy`; legacy IONOS `87.106.13.170` is decommissioned).
  - PostgreSQL + RLS + PostgREST (`NOTIFY pgrst, 'reload schema';`) + Realtime + Storage (`avatars`, `post-images`, POS bucket) + Deno Edge Functions (`push-dispatch` for FCM HTTP v1).
- **Public Ingress:**
  - `app.allonssy.com` → `home-web:/var/www/local_social_web` (**NEVER wipe `/var/www/local_social_web/*`** — it also contains cron-generated HTML, `restaurant_web/`, `merchants/`, `.well-known/`!)
  - `royalfood.allonssy.com`, `*.allonssy.com` → `/var/www/local_social_web/restaurant_web`
  - `supabase.allonssy.com` → `supabase-kong` (`127.0.0.1:8000`)
  - Crawler OpenGraph previews → `/home/deploy/bin/seo_prerender.py` (`127.0.0.1:8088`)
- **Control Room Docs:** `F:\Dev Projects\Web Deploy Hyper V Projects\README.md` (read before server/Caddy/Docker changes).

---

## 3. Codebase Map
- `lib/main.dart`, `lib/app/` — App entry, MaterialApp themes, GoRouter shell, chat singletons.
- `lib/core/` — Auth (`release_auth_storage.dart` custom file-backed PKCE storage), config (`env.dart` untracked, `app_version.dart`, `firebase_web_config.dart`), localization (`fr`/`en` + browser language), utils.
- `lib/features/` — `auth/`, `chat/` (1-on-1 + offer negotiations + read receipts), `moderation/` (`admin_review_screen.dart`, `admin_directory.dart`, `admin_overview.dart`, `marketplace_console.dart`, `professional_console.dart`, `professional_site_editor.dart`, `restaurant_console.dart`), `notifications/`, `profile/`.
- `lib/screens/`, `lib/services/`, `lib/widgets/` — Feed (radius/following/trending/public + vertical video feed), Marketplace, Gigs, 2-tier Business Directory, Search, Feedback, Deep linking.
- `restaurant_web/` — Multi-tenant Restaurant POS & storefront (includes Dec 2026 demo pairing, variant groups, templates, storefront CSS/JS).
- `professional_web/` — Professional website editor & public client view.
- `supabase/migrations/` — Timestamped SQL migrations (synced with `home-web` through `20261219200000_restaurant_demo_guests.sql`).
- `scripts/` — `build_web.sh`, `backup_to_github_vault.sh`, `daily_executive_summary.py`, `daily_social_growth_dispatcher.py`, `generate_daily_reel.py`, `notify_new_posts.py`, `tiktok_buffer_publisher.py`, `sync_backups_from_vps.ps1`, seeding scripts.
- `backups_external/fiscal_archives/` — Preserved legal/NF525 fiscal compliance archives (DO NOT DELETE).

---

## 4. Critical Engineering & Release Rules
- **Navigation:** The 4 main tabs (**Feed, Search, Chat, Notifications**) use `StatefulShellRoute.indexedStack` — switch tabs with `context.go('/...')`, **never** `context.push()`. Push detail screens onto the root navigator.
- **Android Camera/Gallery:** Must use native `MethodChannel` (`com.local_social/camera`) in `MainActivity.kt` (avoids R8 plugin crashes). Keep ProGuard rules in `android/app/proguard-rules.pro`.
- **Web Build:** **Never** run raw `flutter build web` (it skips FCM web key injection). Always use:
  ```bash
  bash scripts/build_web.sh          # Local build only
  bash scripts/build_web.sh --deploy # Build + deploy to home-web (after testing)
  ```
- **Restaurant Web:** Deploy only specific built files into `/var/www/local_social_web/restaurant_web` — never wipe sibling cron HTML or uploads.
- **Email Routing (Cloudflare):** `@allonssy.com` forwards to `ali.kashifmalik@gmail.com`. Always test inbound email from an **external sender** (Gmail deduplicates self-sent messages).
- **Android Signing Vault (Windows only):** `F:\Dev Projects\zRelease Keys\Allonssy\` (upload keystore, `key.properties`, Firebase Admin JSON) and `F:\Dev Projects\zRelease Keys\allonssy-play-publisher.json`. Never commit or copy to `home-web`.

---

## 5. Secrets Zero-Leakage Policy (CRITICAL)
- Never commit or hardcode API keys, tokens, passwords, or `.env*` files.
- Untracked secret files (must stay gitignored): `lib/core/config/env.dart`, `.env`, `.env.local`, `android/app/google-services.json`, `ios/Runner/GoogleService-Info.plist`.
- Always verify `git diff --staged` before committing or pushing.
- Note: Historical `.md` docs removed on `2026-12-21` remain recoverable in Git history; `backups_external/fiscal_archives/DOSSIER_TECHNIQUE_CONFORMITE_POS.md`, `restaurant_web/.../dossier_technique.md`, and symlinked `.claude/` worktree files were intentionally preserved.
