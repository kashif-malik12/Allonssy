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

- **Android** (`com.allonssy.app`, Google Play; `version: 1.3.3+11` in `pubspec.yaml` & `lib/core/config/app_version.dart`).
- **Web** (`https://app.allonssy.com`, `https://royalfood.allonssy.com`, `https://*.allonssy.com`, `https://pro-*.allonssy.com`).
- **iOS** (prepared; `web/.well-known/apple-app-site-association` present).
- **Access Model:** Supports **guest browsing** for public routes (`/feed`, `/search`, `/marketplace`, `/gigs`, `/restaurants`, `/businesses`, `/foods`, `/p/:id`, `/post/:id` and SEO aliases `/actu/`, `/bonplan/`, `/entraide/`) plus authenticated onboarding (`/complete-profile` → `/feed-setup`) and admin routes (`/adminlive`, `/admin/review`, gated by `profiles.is_admin = true`).
- **Languages:** Bilingual **French (`fr`)** (default) and **English (`en`)** via `lib/core/localization/app_locale_controller.dart`, `app_localizations.dart`, and `browser_language*.dart`.
- **Operating Entity:** Tradister SASU (France).

The primary Windows checkout is `F:/Dev Projects/Allonssy`. The server source snapshot at `home-web:/home/deploy/projects/allonssy` declares 1.3.2+10. The PC declares 1.3.3+11. The public web tree and app stores have their own release histories.

## Maintenance backlog recorded on 2026-12-21

- `home-web:/home/deploy/bin/seo_prerender.py` is **older** than local `scripts/seo_prerender.py` (lacks JSON-LD/sitemap/robots and contains a hardcoded fallback anon JWT) — do not overwrite local with the VM copy; consider redeploying the env-driven local version when updating `seo_prerender`.
  - `home-web:/home/deploy/bin/audit_and_polish_catalog.py` is slightly older than local (missing `auto_sync_disabled` and `restaurant_store_id IS NULL` guards).
  - `web/app_version.json` intentionally keeps **`web: 1.3.3+11`** while **`android` and `ios` stay at `1.3.2` build `10`** (because `AppUpdateService` reads it live — bump mobile entries only once `1.3.3+11` is published to Google Play / App Store).
  - Local git branch `worktree-agent-a53c81ca` (`b080fb6`) is behind `main` (can be pruned once confirmed unneeded).
  - Uncommitted/local scratch artifacts in root (`flutter_01..06.log`, `flutter_01.png`, `analyze_output.txt`, `web_build.log`) — ignored or clean up as needed.
