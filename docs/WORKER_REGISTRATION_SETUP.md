# Worker registration, approval and contact: setup guide

## What was added
Customers keep signing up exactly as before. A **Register as Worker** option on the Sign Up page creates the person's own account and saves a **Pending** worker application. An administrator reviews it under **Admin → Labour → Worker applications** and approves or rejects it. **Approving creates the verified labour profile and links it to the applicant's own account in one database transaction.** Approved workers appear in the Labour Directory with a **Call** button (`tel:`) and a real private **Send Message** button; the worker answers in **Messages**.

Nothing was done to your existing database objects. The 8 existing migrations are unchanged; the messaging objects (`worker_accounts`, `conversations`, `messages`, their functions and policies) are reused, not recreated.

## The ONE new migration
`supabase/migrations/20261124000001_worker_applications.sql`  (additive, safe to re-run)

| Kind | Objects |
|---|---|
| Table | `worker_applications` |
| Functions | `submit_worker_application`, `admin_approve_worker_application`, `admin_reject_worker_application` |
| RLS | enabled; one SELECT policy `worker_applications_read` (own rows, or administrator); INSERT/UPDATE/DELETE revoked |
| Indexes | `worker_applications_one_active_per_user` (partial unique), `worker_applications_status_idx`, `worker_applications_user_idx` |
| Trigger | `worker_applications_set_updated_at` (reuses your `set_updated_at()`) |
| Constraints | status, experience 0-70, availability, phone format, text lengths, rejection needs a reason |

Why a migration is genuinely required: nothing in your schema can store an application, and nothing lets a signed-in person submit one without being able to change their own status. `labour` rows are admin-only for writes, `worker_accounts` can only be written by an admin function that needs an e-mail typed in, and `profiles.role` only allows `user`/`admin`.

It does **not** touch `labour`, `labour_public`, the demonstration profiles, `profiles`, `worker_accounts`, `conversations` or `messages` (it only inserts into `labour` and `worker_accounts` inside the approval function, for the approved person).

## Apply it to your existing Supabase project (no CLI needed)
Use the same project that your `.env` points to (`VITE_SUPABASE_URL`). Nothing in `.env` changes.

1. Supabase Dashboard → your project → **SQL Editor → New query**.
2. Paste `supabase/diagnostics/worker_registration_check.sql` → **Run**. It only reads. The "0 prerequisite" rows must be `OK` (they should be, because messaging is already applied). The other rows will be `MISSING` before step 3.
3. New query → paste the **whole** of `supabase/migrations/20261124000001_worker_applications.sql` → **Run**. Expect "Success. No rows returned". If you get an error, stop and send me the exact text; do not edit the SQL.
4. New query → run exactly: `NOTIFY pgrst, 'reload schema';`
5. Re-run the diagnostic from step 2: every row must say `OK`.

(CLI alternative if you use it: `supabase migration list`, then `supabase db push`.)

## First administrator
Unchanged: administrators are made only by a trusted server-side statement (docs/SUPABASE_SETUP.md). Registering as a worker never makes anyone an administrator or verified.

## How the flows work
* **Worker:** Sign Up → *Register as Worker* → fill the form → account created → application saved as Pending → "Worker Application" page explains it is awaiting approval. If your Supabase project requires **e-mail confirmation**, the details are kept as a draft in the account; after confirming and signing in, open **Worker Application** and press **Submit application**.
* **Administrator:** Admin → Labour → **Worker applications** → Pending → *Review details* → **Approve** (a short verification note is required) or **Reject** (a reason is required; the applicant sees it). Approved/Rejected tabs keep the history. A rejected person can correct their details and apply again.
* **Customer:** Labour Directory → worker profile → **Call** (opens the phone dialler with the worker's registered number) or **Send Message** (real, private; you land in Messages on that conversation).
* **Worker after approval:** signs in with the same account → **Messages** (conversations from customers, replies, Submitted / Delivered / Read status) and **My Worker Profile**.

## Duplicate protection
One pending-or-approved application per account (database index). Approval refuses a second real profile with the same phone number and an account that is already linked.

## Remaining manual actions
1. Apply the migration (above).
2. Create at least one administrator if you have none (docs/SUPABASE_SETUP.md).
3. Review each application yourself before approving (BuildPro does not verify identity for you).
4. Decide whether Supabase "Confirm email" should stay on (works either way).

## Troubleshooting
| You see | Fix |
|---|---|
| "Worker registration is not set up…" | Apply the migration; run `NOTIFY pgrst, 'reload schema';` |
| "A real labour profile with this phone number already exists" | Open Labour records, check the existing profile; reject the duplicate application or correct the record. |
| "You already have an application awaiting approval" | Wait for the decision. |
| Worker approved but cannot be messaged | Run the diagnostic; check the profile is verified and listed in `labour_messageable`. |
