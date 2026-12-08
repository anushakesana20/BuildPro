# Deployment guide

## Frontend (static site)
```bash
cp .env.example .env        # fill VITE_SUPABASE_URL and VITE_SUPABASE_ANON_KEY (public values only)
npm ci
npm run typecheck && npm run lint && npm test
npm run build               # output in dist/
```
Host `dist/` on any static host (Netlify, Vercel, Cloudflare Pages, S3+CloudFront, nginx). It is a single-page app: configure a
fallback so every path serves `index.html` (e.g. Netlify `/*  /index.html  200`; nginx `try_files $uri /index.html;`).
Set the same `VITE_*` variables in the host's build settings. The generation Web Worker is bundled by Vite (`worker.format = 'es'`).

## Backend
Follow `docs/SUPABASE_SETUP.md` (migrations, auth URLs, admin, Edge Function). Then optionally `docs/ML_SERVICE.md`.

## Order of operations
1. Backup → `migration list`/`repair` → `db push`.  2. Auth URLs.  3. Create admin.  4. `secrets set` + `functions deploy`.
5. (optional) deploy ML service, set `ML_SERVICE_URL/TOKEN`.  6. Build + host the frontend with the final URL in `ALLOWED_ORIGINS`.

## Production checklist
* [ ] Custom SMTP configured, “Confirm email” decided.  * [ ] `ALLOWED_ORIGINS` lists only your real origins.
* [ ] No `service_role` key in any `.env` / CI variable exposed to the browser build.  * [ ] At least one admin; others are users.
* [ ] Real labour records added and verified (until then only labelled samples appear).  * [ ] Material rates reviewed; mark “market verified” only with a real source.
* [ ] Daily backups enabled.  * [ ] `supabase/tests/manual_rls_checks.sql` passes.
