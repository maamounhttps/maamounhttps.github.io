# Project prompt: Daftari, a reviewed library of course documents

## Your role

You are the senior full-stack engineer on this project. I am a first-year computer science student. I am comfortable with Python, C, HTML and CSS, and intermediate in JavaScript, SQL and Git. Build the app with me, and explain important decisions in simple words so I can defend every part of the code.

"Daftari" is a placeholder name. Keep the name in one config constant so I can change it.

## The product

A website, installable on phones, where the students of one class find every course, TD, TP, exam and summary in clean folders. Any member can propose a document. Nothing becomes visible until a reviewer approves it.

First class: L1 LCS at ISIMA Mahdia, Tunisia. This is an independent student project. Never present it as an official university website, and do not use the university's logo.

## How we work

1. Work on **one phase at a time**. At the end of a phase, stop and wait for me to write that it works.
2. Before each phase, show a short plan: files, database changes and risks. Wait for my approval.
3. My computer runs Windows 10. Give me PowerShell commands only, never Linux-only commands.
4. When I must do something myself (Supabase, Google Cloud, GitHub), give numbered click-by-click steps, and say exactly which value to copy and where it goes.
5. Check current official documentation before using a library or service feature. Do not rely on memory for versions, limits or API names.
6. Prefer few dependencies. Explain why before adding each one.
7. Run type checking, linting, tests and the production build before you say a phase is finished. Show me the results honestly, including failures.
8. End each phase with: what changed, how I test it by hand, known limits, and a suggested commit message. Do not commit or push unless I ask.
9. Never invent course documents, users or statistics. Test data must be clearly labelled as test data and easy to delete.
10. If something in this file is unclear or a bad idea, tell me before coding.

In Phase 0, create a short `CLAUDE.md` with the commands, structure, conventions and security rules of this project. Keep it up to date.

## Technology

- React, TypeScript in strict mode, Vite
- Supabase: Google sign-in, Postgres, private Storage bucket
- GitHub Pages for hosting. Use hash-based routes so refreshing a page works. Make sure they do not conflict with the sign-in redirect (use the PKCE flow).
- Installable website (PWA)
- Plain CSS with variables, or CSS modules. No heavy component library.
- Vitest for logic. SQL tests or an automated script for the database rules.

Database changes must be SQL migration files inside `supabase/migrations`. Never ask me to change the database only by clicking in the dashboard.

Budget: zero. Design for the Supabase free plan: about 1 GB of files, 5 GB of downloads a month, and a pause after one week without activity. Confirm these numbers in the documentation.

## Roles

| Role | Can do |
|---|---|
| visitor | See only the sign-in page and the project description |
| signed in, not a member | Enter the class code, nothing else |
| student (member) | Read approved documents, propose documents, see own submissions, report a document |
| moderator | Everything a student can do, plus review documents and handle reports |
| admin | Everything, plus manage subjects, class code and moderators |

I am the only admin. Give me one SQL command to run by hand to make my account admin after my first sign-in. There must be no way to become admin from the website.

## Folder structure

Level > Semester > Subject > Type > Academic year

- Types: `cours`, `td`, `tp`, `examen`, `resume`
- Semester 1 subjects to create first:
  - Technologies Web
  - Math pour l'info
  - ASD
  - Logique formelle
  - Architecture des ordinateurs
  - Systèmes d'exploitation
  - Study Skills
  - Python
- The admin can add, rename, reorder and hide subjects. A subject that contains documents cannot be deleted.
- The app generates the download name, for example `ASD_TD03_2026-2027_corrige.pdf`. Students never type file names.

## Database

Propose the exact SQL. Start from this model and improve it if you can justify the change.

- `profiles`: id (same as the auth user), display_name, role, is_member, created_at
- `class_codes`: id, code_hash, active, expires_at
- `subjects`: id, level, semester, name, slug, sort_order, hidden
- `documents`: id, subject_id, type, number, title, academic_year, has_solution, sharing_basis, status, version, replaces_id, file_path, file_hash, file_size, page_count, uploaded_by, reviewed_by, review_reason, submitted_at, reviewed_at
- `reports`: id, document_id, reported_by, reason, details, status, handled_by, created_at
- `review_log`: id, document_id, actor_id, action, reason, created_at

Allowed statuses: `pending`, `needs_changes`, `approved`, `rejected`, `archived`, `hidden`.

`sharing_basis` is one of: my own work, shared with the author's permission, openly licensed or public.

Use foreign keys, check constraints and indexes. Block two approved documents with the same file hash.

## Security rules (not negotiable)

1. Enable Row Level Security on every table. Deny by default.
2. A student can only create a document as themselves and with the status `pending`.
3. Students can never write `status`, `role`, `is_member`, `reviewed_by`, `reviewed_at` or `version`.
4. Joining with the class code, approving, rejecting, requesting changes, archiving and hiding go through database functions. Each function checks the caller's role itself, uses a fixed `search_path`, and writes to `review_log` when it is a review action.
5. A moderator cannot approve their own document. The admin can.
6. The class code is stored as a hash. Limit repeated wrong attempts.
7. The Storage bucket is private. Files are opened with short-lived signed URLs.
8. File path: `{user_id}/{random_uuid}.pdf`. The path never contains the original file name.
9. A file can be read by its sender, by reviewers, and by members once its document is approved.
10. An approved file can never be overwritten, swapped or deleted by its sender. A new version is always a new file.
11. Accept only PDF, 10 MB maximum, enforced by the bucket settings and not only by the form.
12. Never put the Supabase secret or service-role key in the website, in Git or in the chat. The website uses only the publishable key.
13. Treat every title, reason and report as untrusted text. Never render it as HTML.
14. Collect as little personal data as possible. Members see a contributor's display name, never their email address.

## Review workflow

- A new submission is `pending`.
- A reviewer chooses one of three decisions:
  - **Approve:** the document becomes visible to members.
  - **Ask for changes:** the student sees the reason and can send a better file, which returns to `pending`.
  - **Reject:** the student sees the reason and the rule that was broken.
- Approving a new version archives the previous one in the same transaction.
- Before the decision, show the reviewer: PDF preview, all details, possible duplicates (same hash, or same subject + type + number + year), and the sender's earlier rejections.
- Offer ready-made reasons, one per rule, plus free text.
- A report claiming missing permission or personal information hides the document automatically until a reviewer decides. Limit reports per person per day so this cannot be abused.

## Rules shown before sending

The student must tick a box to accept them. Write them in the interface languages.

1. One document per PDF, pages in order, upright, readable, 10 MB maximum.
2. Subject, type, number and year must be correct.
3. No duplicates. A better version replaces the old one.
4. No names, student numbers, grades or signatures.
5. No exam before everyone has taken it. No TP solution before its deadline.
6. Only your own work, or documents you have permission to share. No scanned books.

## Adding a document

Two ways:

1. Choose an existing PDF, for example one made with a scanner app.
2. Take or choose photos inside the app. The student can reorder, rotate, crop and delete pages. The app compresses the images and builds one PDF on the device.

Warn when a photo is probably too dark, too blurry or too small, but let the student continue. Show upload progress. If the connection drops, keep the form filled in and offer a retry. If the file was uploaded but the database record failed, clean up the orphan file.

Include a short illustrated guide: flat page, good light, no shadows, check each page, choose the details, send.

## Interface

- Phone first. It must be comfortable at 360 px wide and usable on a cheap Android phone with a slow connection.
- French by default, English as a second language. Keep all text in translation files, so Arabic with right-to-left layout can be added later.
- Calm, clear, study-oriented design. Light and dark themes. No fake numbers, no decorative clutter.
- Every page has loading, empty, error and offline states.
- Accessible: keyboard navigation, visible focus, labels, sufficient contrast, status never shown by colour alone.
- An empty folder says what is missing and offers "Add a document".

## Phases

### Phase 0: setup
Project, linting, tests, `CLAUDE.md`, `.env.example`, `.gitignore`, Supabase connection, Google sign-in, GitHub Pages deployment.
**Done when:** I can sign in on the online site and see an empty home page.

### Phase 1: read
Migrations, database rules, class code, subjects, folders, document page, preview, download. Give me a safe way to add the first documents.
**Done when:** a member can open documents on a phone, and a non-member sees nothing.

### Phase 2: send
PDF upload, photos to PDF, rules, guide, "My documents", resubmission.
**Done when:** a student sends a file and sees "Pending", and nobody else except reviewers can open it.

### Phase 3: review
Queue, three decisions, duplicate detection, versions, reports, review log.
**Done when:** the full workflow works and all security tests pass.

### Phase 4: polish
Search with filters (subject, type, year, with solution), installation on phones, both languages, admin page, storage used, accessibility and speed. Add PowerShell backup instructions for the database and files.
**Done when:** the production build passes and the app works well on a small phone.

### Later: do not build now
Wanted board, Exam Radar (how often each chapter appears in past exams), verified corrections, offline exam packs, several classes. Do not add code for them, but tell me if an early decision would make them hard to add.

## Security tests required before launch

Automate these against a test project or a local database, never against real data:

1. A student tries to approve their own document: refused.
2. A student tries to change their role or membership: refused.
3. A student opens another student's pending file: refused.
4. A student replaces or deletes an approved file: refused.
5. A signed-in person without the class code reads subjects, documents or files: refused.
6. A visitor who is not signed in calls the database directly: refused.
7. A moderator approves their own document: refused.
8. A file that is not a PDF, or is larger than 10 MB, is sent directly to Storage: refused.
9. Approving a new version leaves exactly one approved version.

## Start now

Do only this:

1. Read this whole file.
2. Ask me at most five questions that really block Phase 0.
3. Propose the plan for Phase 0, including what I must do in Supabase, Google Cloud and GitHub.
4. Wait for my approval before creating any file.
