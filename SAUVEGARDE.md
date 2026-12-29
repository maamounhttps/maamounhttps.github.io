# Backup and restore (Windows, PowerShell)

The free plan of Supabase has no automatic backup. Make one every month, and before every holiday.

## Make a backup

1. Open the [API keys of the real project](https://supabase.com/dashboard/project/_/settings/api-keys) and copy the **secret key** (`sb_secret_...`).
2. In PowerShell:
   ```powershell
   cd "C:\Users\YOUR-NAME\daftari"
   npm run backup
   ```
3. Press **Enter** to accept the address of the project.
4. Paste the secret key (right click), then press **Enter**. Nothing is displayed: this is normal.
5. Wait for **Backup complete**. If you see **STOPPED**, run it again: files already saved are not downloaded twice.
6. Empty the clipboard: `Set-Clipboard " "`

The backup is in the folder `daftari-backup`, next to the project folder:

- `<project>\<date>\`: the tables, as readable JSON files
- `<project>\files\`: the PDF files, downloaded only once, because the free plan allows 5 GB of downloads a month

**Keep this folder private.** It contains names, email addresses and who reported a document. Never put it in the repository. Copy it to a USB key or a private drive, so that a broken PC does not destroy it.

Files deleted online stay in the folder `files`. If a document was removed because it showed personal information, delete it there too.

## Restore into a new project

Only if the real project is lost. If it is only paused, use **Resume project** in the dashboard instead: Supabase allows it for one year.

1. Create a new Supabase project. Run every file of `supabase/migrations` in the SQL Editor, in order, then `supabase/manual/check.sql`.
2. In PowerShell, with the date of your backup:
   ```powershell
   npm run restore -- "C:\Users\YOUR-NAME\daftari-backup\PROJECT\2027-01-15_18-30-00"
   ```
3. Give the address of the **new** project, its secret key, then type its name to confirm. The program refuses a project that already contains people or documents.
4. Set up Google sign-in in the new project, as in Phase 0.
5. Put the new address and the new publishable key in `.env.local` and in the GitHub variables, then publish the site again.
