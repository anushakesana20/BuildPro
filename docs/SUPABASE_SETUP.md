# Supabase setup guide

Nothing here was executed against a real Supabase project during development (no network/credentials were available). Every
step below is therefore **manual and untested by me**; the checks in section 7 tell you whether it worked.

## 0. Is the existing project still alive?
`.env` contains `VITE_SUPABASE_URL=https://rskvpyggudnoibeznfrd.supabase.co` and an anon key. They were kept unchanged. Open
`https://supabase.com/dashboard` and check that this project exists and is not paused. If it is gone, create a new project and
follow sections 1-6 (all migrations run in order on an empty database).

## 1. Install the CLI and link
```bash
npm i -g supabase            # or: npx supabase ...
supabase login
supabase link --project-ref <your-project-ref>      # the part before .supabase.co
```

## 2. Before `db push` — protect existing data (IMPORTANT)
Two OLD migrations (`20260921050535_...`, `20260922011832_...`) begin with `DELETE FROM labour;`. They must **never be replayed**
on a database that holds labour records. Check what the remote database believes it has applied:
```bash
supabase migration list
```
* All three old versions listed as applied on the remote side → fine, go to step 3.
* Old versions missing on the remote side (you applied the SQL by hand in the dashboard) → mark them applied, **do not run them**:
```bash
supabase migration repair --status applied 20260920030144
supabase migration repair --status applied 20260921050535
supabase migration repair --status applied 20260922011832
```
Take a backup first (Dashboard → Database → Backups, or `supabase db dump -f backup.sql`).

## 3. Apply the new migrations
```bash
supabase db push
```
Adds (all idempotent, no drops, no deletes, constraints are `NOT VALID` so existing rows are not touched):
`20261101000001` profiles/roles/timestamps/constraints · `20261101000002` materials, labour verification + `labour_public` view,
saved designs, project history, contact messages, rate limiting · `20261101000003` `save_project_bundle`, admin functions.
Existing auth users get a profile row automatically.

## 4. Authentication settings (Dashboard → Authentication)
* **URL configuration → Site URL**: your deployed URL (e.g. `https://app.example.com`).
* **Redirect URLs**: add `https://app.example.com/reset-password` and `http://localhost:5173/reset-password`.
* **Providers → Email**: enabled. Choose **Confirm email** on or off. The app handles both: with it on, sign-up shows “check your
  email”; with it off, the user is signed in immediately.
* Password minimum: set to at least 8 (the app also enforces 8 + a letter + a number).
* For real e-mail delivery configure custom SMTP (the built-in sender is heavily rate limited).

## 5. Create the first administrator (no password in code)
Admins are created only by a trusted server-side statement. In the **SQL editor** (runs as the database owner):
```sql
update public.profiles set role = 'admin'
where id = (select id from auth.users where email = 'you@example.com');
```
A normal user cannot do this: the `profiles_protect_role` trigger rejects role changes from any signed-in non-admin. The admin UI
(`/admin`) only hides links; the database enforces access.

## 6. Edge Function (cost prediction)
```bash
supabase secrets set ALLOWED_ORIGINS="https://app.example.com,http://localhost:5173"
# optional - only after the ML service is deployed (docs/ML_SERVICE.md):
supabase secrets set ML_SERVICE_URL="https://ml.example.com" ML_SERVICE_TOKEN="<long random string>"
supabase functions deploy predict-cost
```
`verify_jwt = true` is set in `supabase/config.toml`. `SUPABASE_URL` and `SUPABASE_ANON_KEY` are injected by the platform; the
service-role key is not used anywhere.

## 7. Verify (manual)
1. Run `supabase/tests/manual_rls_checks.sql` in the SQL editor with two test users: every `EXPECT` line must hold.
2. Sign up twice (two browsers), create a project in A, try to open it from B by URL/ID → must fail.
3. As admin: `/admin` → Overview loads; add a material rate; add a labour record (stays *pending*, not public); verify it with a note.
4. As a normal user: `/admin` redirects; calling `rpc('admin_platform_stats')` returns “Administrator access required”.
5. Cost page → “Get prediction”: you must see either “trained model … (version …)” or the explicit “temporary rule-of-thumb … NOT connected”.

## 8. Rollback
All changes are additive. To disable a feature without losing data, revoke/replace the policy or function concerned; do **not** drop
tables that contain user data.
