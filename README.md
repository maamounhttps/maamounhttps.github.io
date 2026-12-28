# Daftari

A website where the students of one class find their course documents in clean folders. Every proposed document is reviewed before it is published.

This is an **independent student project**. It is not an official university website.

## Run it on Windows

You need Node.js 24 or newer and a free Supabase project with Google sign-in enabled.

```powershell
npm ci
Copy-Item .env.example .env.local   # then fill in the two values
npm run dev
```

Open http://localhost:5173/.

## Check it

```powershell
npm run typecheck
npm run lint
npm test
npm run build
```

Built with React, TypeScript, Vite and Supabase. Hosted on GitHub Pages.
