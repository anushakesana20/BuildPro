# BuildPro — Worker self-registration, admin approval and contact: report

Base: `BuildPro_Final_Consolidated_v2` (same project, nothing recreated). `.env`, Supabase URL/credentials and the 8 existing migrations are unchanged (hash-checked).

## 1. What was found before changing anything
* `worker_accounts` already links ONE verified, non-demo labour profile to ONE auth user, guarded by a trigger; only `admin_link_worker_account(labour_id, e-mail)` could write it (the admin had to type the e-mail).
* `labour_public` already shows `contact` only for verified non-demo rows; `labour_messageable` already lists linkable workers; messaging functions and RLS already exist and were reported OK by your diagnostic. All reused.
* No table could hold an application; `profiles.role` only allows `user`/`admin`; Sign Up had one customer form; the profile page used the demo popup only; the directory had no demo/real badges and no Call button.

## 2. Changes
**Database (one new additive migration, `20261124000001_worker_applications.sql`)**: table `worker_applications` (RLS: own rows or admin; direct writes revoked; partial unique index = one pending-or-approved per account), `submit_worker_application` (identity and e-mail from `auth.uid()`/`auth.users`, never from the browser; admins and already-linked accounts refused), `admin_approve_worker_application` (admin-only; locks the row; creates the verified non-demo labour profile, links it to the applicant's own account in `worker_accounts`, marks approved — one function = one transaction, so a half-approved worker cannot exist; refuses duplicate phone / already-linked), `admin_reject_worker_application` (admin-only, reason required). Plus read-only `supabase/diagnostics/worker_registration_check.sql`. No DROP/TRUNCATE/DELETE, no change to `labour`, `labour_public`, `profiles`, messaging objects, or any existing policy.

**App**: Sign Up with *Register as Customer / Register as Worker* (customer path unchanged), worker form (name, e-mail, password + confirm, phone, city, trade, experience, availability, skills), `Worker Application` status page (pending / approved / rejected + re-apply), Admin → Labour → **Worker applications** (pending / approved / rejected, details, approve with verification note, reject with reason, no e-mail copying), directory cards and profile show **Verified worker** vs **Sample profile: not a real worker**, verified profiles show the phone and a `tel:` **Call** button, real **Send Message** for linked workers (customer is taken to `/messages?c=…` with the success notice only after the server confirmed), demo profiles keep the demo-only popup and make no messaging lookup, nav link for applicants, Messages shows the arrival notice. Worker replies use the existing Messages page.

## 3. Test results — what was actually executed
No network and no PostgreSQL in the sandbox. **No Supabase project, browser, or real e-mail confirmation was used.**

### Executed and passed
| Area | Result |
|---|---|
| TypeScript logic tests (shim runner, not real vitest): worker registration A–F, messaging, rates, ML client, labour popup static, floor plan/3D, persistence, migration safety | **350 passed, 0 failed** |
| ↳ Test A (customer unchanged, no admin/worker powers), B (register → Pending, visible to admin, not public, cannot self-approve, duplicates, validation), C (approve → verified profile linked to the same account, atomic rollback, no double approval, duplicate phone refused, reject needs reason, re-apply), D (tel: link only for real verified, customer→worker→customer conversation, demo/pending/rejected cannot be messaged), E (customer/worker cannot read others' applications or conversations; unauthorised approve/reject/direct writes refused), F (8 migrations byte-identical, new migration additive and idempotent, SQL contains the atomic sequence, diagnostics cover every object) | included above |
| Python: 25 tests (all 15 house types, reconciliation, API) and 14 legacy `ml-service` tests; retrain + prediction for all 15 types; comparison report regenerated | passed |
| Typecheck of new non-React modules; syntax check of every changed/added TSX | no errors |

**Important limit:** Tests A–E ran against an in-memory **model** of the SQL rules (same rules and error codes), not against PostgreSQL. The SQL file was checked only statically (text checks). It has never been executed.

### Updated but NOT executed
`src/test/labourMessaging.ui.test.tsx` (jsdom/React Testing Library): I rewrote the parts that assumed "demo popup on every profile, no badges" and added tests for Call, real messaging, demo lookups. They need real vitest + jsdom, which could not be installed here.

### Not run (please run on your PC)
`npm run typecheck`, `npm run lint`, `npm test` (real vitest), `npm run build`; the real PostgreSQL test `messagingDb.test.ts`; anything in a browser (sign-up form, admin screen, Call link on a phone, messaging between two accounts); the migration on your Supabase project; behaviour with e-mail confirmation on.

### Failed
Nothing that was executed failed. (3 failures during development were fixed and re-run: an unfriendly error text for admin applicants, and two wrong counts in my own tests.)

## 4. Things to know
* Your messages mention **30** demonstration profiles; the seed migration `20260922011832` defines **48** (it deletes and re-inserts). I cannot see your live database, so I could not confirm the count. The new work never modifies existing labour rows.
* If "Confirm email" is on in Supabase, the application cannot be submitted at sign-up (no session yet); the details are stored as a harmless draft and the person presses **Submit application** after first sign-in. Never test-verified against real Supabase.
* BuildPro cannot verify a worker's identity; the administrator's note is the record of how they did.

## 5. Apply and run
See `docs/WORKER_REGISTRATION_SETUP.md` (diagnostic → migration → `NOTIFY pgrst, 'reload schema';` → diagnostic).

Windows (Command Prompt):
```
cd C:\path\to\BuildPro\project
npm.cmd install
npm.cmd run typecheck
npm.cmd run lint
npm.cmd test
npm.cmd run build
npm.cmd run dev
```
Optional ML service (separate window): `python -m venv .venv`, `.venv\Scripts\activate`, `pip install -r requirements.txt`, `python ml_api.py`.

## 6. Remaining manual actions
Apply the migration; make sure an administrator exists; review applications before approving; run the checks in "Not run"; do a two-account manual test (customer + worker) in the browser.
