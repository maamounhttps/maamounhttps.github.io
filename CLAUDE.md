# Daftari

Reviewed library of course documents, for several separate classes. The full specification is in `PROMPT_CLAUDE_CODE.md`: read it before starting a phase. Independent student project: never present it as an official university site, never use the university's logo.

**Phases 0 to 8 are finished and online (7 is several classes, 8 the offline packs).** Nothing else is planned. For new work: one phase at a time. Show a plan, wait for approval, build, then stop until the owner says that it works.

## Commands (Windows, PowerShell)

| Command | Use |
|---|---|
| `npm run dev` | Local site at http://localhost:5173/ (needs `.env.local`, see `.env.example`) |
| `npm run typecheck` | TypeScript |
| `npm run lint` | ESLint |
| `npm test` | Vitest |
| `npm run test:security` | Database and Storage rules, on the project `daftari-test` only (needs `.env.test.local`) |
| `npm run backup` | Saves tables and files next to the project, in `daftari-backup`. See `SAUVEGARDE.md` |
| `npm run build` | Production build in `dist` (needs the same two values) |

Run typecheck, lint, tests and build before saying that a phase is finished, and report failures honestly.

## Structure

- `src/config.ts`: the site name, only here
- `src/env.ts`: checks the Supabase values, in the build and in the browser
- `src/lib/`: Supabase client, hash router, network state
- `src/auth/`: Google sign-in and session
- `src/i18n/`: texts. `fr.ts` is the reference, `en.ts` must have the same keys
- `src/account/`: who I am, class code
- `src/library/`: subjects, documents, files, PDF reading. `send.ts` sends a file, then creates the document. `review.ts`: decisions and reports
- `src/packs/`: offline packs. `db.ts` is the browser's database (IndexedDB), `packs.ts` downloads and updates, `viewer.ts` asks the service worker to keep the PDF viewer
- `src/photos/`: turn, crop and shrink photos, warnings, and our own small PDF builder
- `src/pages/`, `src/components/`, `src/styles/`
- `src/fonts/`: the title font (Bricolage Grotesque, licence in `OFL.txt`), on our own site
- `src/sw.js`: service worker, filled in by `vite.config.ts`. It never keeps documents or answers of Supabase
- `supabase/migrations/`: every database change, as SQL files. Never edit a file that was already run: add a new one
- `supabase/manual/`: read-only check and example commands for the SQL Editor
- `.github/workflows/deploy.yml`: checks, then publishes `main` to GitHub Pages

## Database

- The Supabase command-line tool is blocked on the owner's PC. The owner pastes each migration into the SQL Editor, first in `daftari-test`, then in the real project, then runs `supabase/manual/check.sql`.
- Push website code only after the real project has the migrations it needs.
- New tables and functions are closed by default: every access is an explicit `grant` plus a policy.
- `memberships` replaces `is_member`. Roles are changed only from the SQL Editor (`private.make_admin`, `private.set_moderator`).
- Limits per person: 10 pending documents, 20 files a day, 5 files without a document. Error codes: `DF001` too many pending, `DF002` already published, `DF003` changed or already decided, `DF004` 3 reports today, `DF005` already reported.
- Storage checks only the declared type: a fake PDF can be sent. Reviewers are the real protection.
- Decisions and reports share one lock (`daftari review`). Approving archives every other online version of the same document (`private.all_versions`).
- Files are deleted only through Storage, never with SQL. The admin can delete the file of a rejected, archived or removed document (`private.is_finished`), and restore it while the file exists. `DF006`: another version is online.
- Wanted board: "found" is worked out each time (`private.request_answer`), never stored, except for a request without a number. Members never see who asks. `DF007` already online, `DF008` 5 open requests.
- Several classes: one class per person, except the admin, who is in all of them. A moderator decides only in their own class (`private.can_review`). Subject addresses are unique on the whole site: the second "ASD" is `asd-2`. The same file can be published once per class.
- Proposals: anyone signed in proposes a class, members propose a subject, only the admin decides. `DF009` already exists, `DF010` too many proposals.
- Helper functions used by policies live in the schema `private`, which the API does not expose.

## Offline packs

- One pack per subject, only on the device. Signing out deletes them, after a warning. Another account deletes them too.
- `App` opens the pages of the packs before checking the account, so they work with an expired session and no network.
- At each connection the list is asked again: a removed document is deleted from the device.
- The service worker keeps the PDF viewer only when the cache `daftari-has-packs` exists, and a new version keeps it before replacing the old one.

## Conventions

- The owner is a first-year student: simple code, simple explanations, PowerShell commands only.
- Few dependencies, exact versions. Explain why before adding one. Check official docs, not memory.
- TypeScript stays below 6.1 until `typescript-eslint` supports a newer version.
- No visible text in components: always `t('key')`. French by default.
- Colours and sizes come from `tokens.css`. Use `inline`/`block` CSS properties, not left/right (Arabic later).
- Design: a school notebook. Ink blue is the only accent, red is only the margin line of titles, and only the covers of subjects are colourful. One `button` per page, then `button-second` and `button-quiet`.
- `NavBar` is the main menu: at the bottom of phones, at the top from 56rem.
- Phone first (360 px). Every page has loading, empty, error and offline states. Status is never shown by colour alone.
- Routes live after `#`. Never name a route parameter `code`, `error`, `error_code`, `error_description` or `access_token`.
- No invented documents, users or statistics. Test data is clearly labelled.
- Do not commit or push unless the owner asks.
- `Search`, `Wanted`, `Propose`, `Packs`, `PackForm`, `Admin`, `Review` and `AddDocument` are downloaded only when they open, inside `LazyPage`.

## Security rules

- The website uses only the `sb_publishable_` key. No secret key, password or token in the code, in Git or in the chat.
- Hiding something in the interface protects nothing. Protection is in the database: Row Level Security on every table, deny by default.
- Students never write `status`, `role`, memberships, `reviewed_by`, `reviewed_at` or `version`. Sensitive actions go through database functions that check the role and fix `search_path`.
- Nobody can become admin from the website.
- The Storage bucket is private: PDF only, 10 MB maximum, short-lived signed URLs, path `{user_id}/{random_uuid}.pdf`.
- User text is never rendered as HTML (ESLint blocks it).
- Members see display names, never email addresses.
- Security tests never run against real data.
