# Daftari

Reviewed library of course documents for one class. The full specification is in `PROMPT_CLAUDE_CODE.md`: read it before starting a phase. Independent student project: never present it as an official university site, never use the university's logo.

**Current phase: 0 (setup).** One phase at a time. Show a plan, wait for approval, build, then stop until the owner says that it works.

## Commands (Windows, PowerShell)

| Command | Use |
|---|---|
| `npm run dev` | Local site at http://localhost:5173/ (needs `.env.local`, see `.env.example`) |
| `npm run typecheck` | TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Vitest |
| `npm run build` | Production build in `dist` (needs the same two values) |

Run typecheck, lint, tests and build before saying that a phase is finished, and report failures honestly.

## Structure

- `src/config.ts`: the site name, only here
- `src/env.ts`: checks the Supabase values, in the build and in the browser
- `src/lib/`: Supabase client, hash router, network state
- `src/auth/`: Google sign-in and session
- `src/i18n/`: texts. `fr.ts` is the reference, `en.ts` must have the same keys
- `src/pages/`, `src/components/`, `src/styles/`
- `supabase/migrations/`: every database change, as SQL files (from Phase 1)
- `.github/workflows/deploy.yml`: checks, then publishes `main` to GitHub Pages

## Conventions

- The owner is a first-year student: simple code, simple explanations, PowerShell commands only.
- Few dependencies, exact versions. Explain why before adding one. Check official docs, not memory.
- TypeScript stays below 6.1 until `typescript-eslint` supports a newer version.
- No visible text in components: always `t('key')`. French by default.
- Colours and sizes come from `tokens.css`. Use `inline`/`block` CSS properties, not left/right (Arabic later).
- Phone first (360 px). Every page has loading, empty, error and offline states. Status is never shown by colour alone.
- Routes live after `#`. Never name a route parameter `code`, `error`, `error_code`, `error_description` or `access_token`.
- No invented documents, users or statistics. Test data is clearly labelled.
- Do not commit or push unless the owner asks.

## Security rules

- The website uses only the `sb_publishable_` key. No secret key, password or token in the code, in Git or in the chat.
- Hiding something in the interface protects nothing. Protection is in the database: Row Level Security on every table, deny by default.
- Students never write `status`, `role`, `is_member`, `reviewed_by`, `reviewed_at` or `version`. Sensitive actions go through database functions that check the role and fix `search_path`.
- Nobody can become admin from the website.
- The Storage bucket is private: PDF only, 10 MB maximum, short-lived signed URLs, path `{user_id}/{random_uuid}.pdf`.
- User text is never rendered as HTML (ESLint blocks it).
- Members see display names, never email addresses.
- Security tests never run against real data.
