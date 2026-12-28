# Allonssy permanent rules

[Product](PROJECT.md) · [Engineering](AGENTS.md) · [Change log](DECISIONS.md)

> **LOCKED — OWNER-ONLY FILE:** Do NOT edit, modify, overwrite, delete, or reformat this file unless the owner explicitly instructs you to change it with specific instructions, or the owner edits it manually. Agents may read this file and propose changes in chat only.

- Preserve guest discovery and free marketplace access. Describe paid Pro features as proposals until approved and implemented.
- Keep generated content, unclaimed merchant listings and real resident activity separate in growth reports. Never reuse a tenant's admin session for another storefront.

- Make and verify changes locally. Get explicit approval before pushing to main or deploying to home-web.
- Keep the professional and restaurant storefronts isolated by tenant. Preserve the zero-commission marketplace.
- Keep Android and iOS update metadata aligned with the actual store releases.

## Working agreements

- Keep credentials, private records, access tokens and raw logs out of project documents and commits. Review the diff before sharing changes.
- Preserve unrelated work. Obtain approval before publishing, deploying or running external actions.
- Use `DECISIONS.md` for dated changes, their rationale and verification. Keep task conversations in History.

## Secrets Zero-Leakage Policy (CRITICAL)
- Never expose, publish, hardcode, paste, log, or commit any API key, token, password, private key, certificate, keystore, service account JSON, or `.env*` file anywhere public (Git repos, public web roots, docs, issues, screenshots, prompts, or chat). Keep all secrets and keys strictly private in local/VM-only environment files or vaults.
- Untracked/gitignored secret & local-only paths: `lib/core/config/env.dart`, `.env`, `.env.*`, `.env.local`, `supabase/.env.local`, `scripts/.env.local`, `android/app/google-services.json`, `ios/Runner/GoogleService-Info.plist`, `web/firebase-messaging-sw.js`, `android/key.properties`, `android/*.jks`, `android/*.keystore`, `backups_external/`, `*.dump`, `marketing/.campaign/`.
- **Leak incident rule:** If a secret or key is ever exposed (in Git, logs, screenshots, or chat), treat it as compromised — stop, notify the owner, revoke/rotate it immediately, and purge it.
- Always verify `git diff --staged` before committing or pushing.
- Historical `.md` docs removed on `2026-12-21` (commit `48af56e`) remain recoverable in Git history; `backups_external/fiscal_archives/DOSSIER_TECHNIQUE_CONFORMITE_POS.md`, `restaurant_web/.../dossier_technique.md`, and symlinked `.claude/` worktree files were intentionally preserved.

## Hosting Lock (VM-Only)
- **This project is hosted on the VM (`web-hosting-01` / `home-web`) and stays on the VM.** Do NOT migrate, move, or redeploy the web, POS, Supabase, backend, or services to another host or cloud platform unless the owner gives explicit, specific instructions. (The Flutter mobile app checkout is local at `F:\Dev Projects\Allonssy\app\`.)

## Operational Guardrails
- **No destructive actions without approval:** Do NOT run `rm -rf`, `git reset --hard`, `git clean`, `docker system prune`, drop databases, overwrite `.env`, or wipe `/var/www/local_social_web/*` without explicit owner confirmation.
- **Backup before risky changes:** Take and verify a backup before database migrations, schema edits, bulk updates/deletes, or container/service rebuilds.
- **Network & port lock:** Keep internal apps, Supabase, APIs, and databases bound to `127.0.0.1` or Tailscale only (behind `cloudflared` + `host-caddy`). Never bind to `0.0.0.0` or open public firewall ports without explicit owner approval.
- **Separate approvals:** Editing code does **not** authorize committing, pushing to `main`, deploying, sending emails, posting publicly, or changing billing. Obtain explicit approval for each action and scope.
- **Public vs. private data:** Never put real customer, merchant, resident, tenant, PII, or personal financial data in demos, test fixtures, screenshots, or public marketing.
- **Doc sprawl lock:** Keep only the 4 canonical root docs (`AGENTS.md`, `NOTES.md`, `PROJECT.md`, `DECISIONS.md`) on `home-web` (never duplicated in Windows `Allonssy\web\`). Do NOT create extra `.md` files or overwrite a newer copy with an older one.


## Strict 4-File Documentation Lock (NO NEW `.md` FILES)
- **ONLY these 4 `.md` files are allowed in this project:** `AGENTS.md`, `NOTES.md`, `PROJECT.md`, and `DECISIONS.md`.
- **Do NOT create ANY new `.md` file** (no `TODO.md`, `PLAN.md`, `SUMMARY.md`, `REPORT.md`, `CHECKLIST.md`, etc.) anywhere in the repo unless the owner explicitly orders a specific new file by name. Merge all checklists, plans, notes, and summaries into the existing 4 files (`PROJECT.md` for scope/to-dos, `DECISIONS.md` for changelog, `AGENTS.md` for engineering guide; `NOTES.md` stays owner-locked).

## QA & Handover (Local n8n Automation Server)
- **Where possible, use the local `n8n` automation server (`Automation-01` / `automation-01`, `127.0.0.1:5678`, backed by local Ollama on `ai-server-01`) to run token-free QA tests before handover.**
- Prefer automated local `n8n` workflows (zero cloud LLM tokens) for repeatable end-to-end, regression, and API-contract checks before reporting work as ready for handover.

## AI CLI Configs, PATs & Client Key Defaults (Mandatory — 2026-12-28)
- **Never commit AI CLI / MCP config files** (`.gemini/settings.json`, `.claude/settings.local.json`, `.cursor/mcp.json`, `.codex/config.toml`, `mcp.json`, `.mcp.json`) — always keep them in `.gitignore`.
- **Never commit personal access tokens (PATs)** in source or configs (Supabase `sbp_*`, GitHub `ghp_*`/`github_pat_*`, Vercel `vcp_*`/`vercel_*`, Cloudflare `cfut_*`, Resend `re_*`, OpenAI/Anthropic `sk-*`, Stripe `sk_live_*`/`whsec_*`).
- **No hardcoded `AIza...` key `defaultValue` fallbacks** in client source code (e.g., Dart `String.fromEnvironment(..., defaultValue: '')`); inject client keys at build time via `--dart-define` / `.env.local` and keep every GCP API key restricted by app/referrer/IP and minimal API targets.
- **If a PAT or secret is ever committed:** revoke/rotate it immediately at the provider first, remove it with `git rm --cached`, add it to `.gitignore`, and verify with `F:\Dev Projects\Run Security Audit.bat`.
