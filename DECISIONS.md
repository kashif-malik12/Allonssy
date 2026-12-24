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
