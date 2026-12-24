# Allonssy permanent rules

[Product](PROJECT.md) · [Engineering](AGENTS.md) · [Change log](DECISIONS.md)

The owner maintains this file manually. Agents may read it and propose changes in chat. Do not edit it without an explicit request.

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
- Never commit or hardcode API keys, tokens, passwords, or `.env*` files.
- Untracked/gitignored secret & local-only paths: `lib/core/config/env.dart`, `.env`, `.env.*`, `.env.local`, `supabase/.env.local`, `scripts/.env.local`, `android/app/google-services.json`, `ios/Runner/GoogleService-Info.plist`, `web/firebase-messaging-sw.js`, `android/key.properties`, `android/*.jks`, `android/*.keystore`, `backups_external/`, `*.dump`, `marketing/.campaign/`.
- Always verify `git diff --staged` before committing or pushing.
- Historical `.md` docs removed on `2026-12-21` (commit `48af56e`) remain recoverable in Git history; `backups_external/fiscal_archives/DOSSIER_TECHNIQUE_CONFORMITE_POS.md`, `restaurant_web/.../dossier_technique.md`, and symlinked `.claude/` worktree files were intentionally preserved.
