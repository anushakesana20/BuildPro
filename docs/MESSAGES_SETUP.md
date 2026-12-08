# Messages: fixing "The server is missing a required database update"

## What the message means
The Messages page asks your Supabase database to run functions such as `list_my_conversations()`. PostgREST answered "function not found" (error `PGRST202`). Those functions, and the tables behind them, are created by **one existing migration file that has not been applied to your Supabase project yet**:

`supabase/migrations/20261123000001_worker_messaging.sql`

I could not look inside your live database (I have no access to it), so the list below is what that migration creates and what the app needs. The read-only check in step 1 tells you exactly which of them are really missing in *your* project.

### Objects Messages needs (all created by that one migration)
| Kind | Names |
|---|---|
| Tables | `worker_accounts`, `conversations`, `messages` |
| View | `labour_messageable` (ids of workers that can receive messages) |
| Functions (RPC) | `send_worker_message`, `reply_in_conversation`, `list_my_conversations`, `unread_message_count`, `mark_messages_delivered`, `mark_conversation_read`, `admin_link_worker_account`, `admin_unlink_worker_account`; internal: `messaging_store`, `worker_accounts_guard` |
| RLS policies (SELECT only, participants only) | `worker_accounts_read`, `conversations_participants_read`, `messages_participants_read` |
| Indexes | `conversations_customer_idx`, `conversations_worker_idx`, `messages_conversation_idx`, `messages_recipient_idx`, `messages_sender_recent_idx` |
| Triggers | `worker_accounts_guard_trg`, `conversations_set_updated_at` |
| Constraints | `conversations_unique_thread`, `conversations_distinct_parties`, `messages_body_length`, `messages_status_known`, `messages_distinct_parties` |

It also depends on things from earlier migrations: `profiles` (+`full_name`), `is_admin()`, `set_updated_at()`, `labour` with `is_demo`, `trade`, `verification_status`.

### Why no new SQL file was written
The migration above already contains everything required, is **additive** (no DROP TABLE, no TRUNCATE, no DELETE of existing rows, no change to `labour` / `labour_public` / your 30 demo profiles) and is safe to re-run (`CREATE ... IF NOT EXISTS`, `CREATE OR REPLACE`; its only `DROP POLICY/TRIGGER IF EXISTS` statements refer to its own three policies and two triggers). A second migration would only duplicate it, so none was added.

## Step by step (Supabase website, no command line)
Use the **same** Supabase project that your `.env` points to (`VITE_SUPABASE_URL`). Nothing in `.env` changes.

1. **Check first.** Supabase Dashboard → your project → **SQL Editor** → **New query**. Open `supabase/diagnostics/messaging_check.sql` from this project, paste everything, click **Run**. It only reads; it changes nothing. Every row says `OK` or `MISSING`.
2. **If any "0 prerequisite" row is MISSING**, apply the migration named in its last column first (they are in `supabase/migrations/`, oldest name first), then come back to step 3.
3. **Apply the messaging migration.** New query → paste the whole of `supabase/migrations/20261123000001_worker_messaging.sql` → **Run**. You should see "Success. No rows returned". If you see an error, stop and send me the exact text; do not edit the SQL.
4. **Refresh the API cache.** New query → run exactly: `NOTIFY pgrst, 'reload schema';` (Supabase usually does this itself; running it is harmless and removes the common "still not found" delay).
5. **Check again.** Re-run `messaging_check.sql`. Every row must be `OK`.
6. Reload the website's Messages page. The notice disappears and you see "No conversations yet".

Alternative with the Supabase CLI (only if you already use it): `supabase link` to the same project, `supabase migration list` to see what is pending, then `supabase db push`. This applies *every* pending migration, not only messaging.

## Making a real conversation possible (administrator, one time per worker)
Messaging is private between a **customer** and a **registered worker**. A worker can receive messages only when an administrator has linked their account. The 30 demonstration profiles can never be linked (the database refuses it); they keep the demo "Send Message" popup.

1. The worker creates a normal BuildPro account (Sign up) with their own e-mail address.
2. Administrator → **Admin → Labour**: add the worker with their **real** details (BuildPro never invents workers), then **Verify** them (a note describing how you verified them is required).
3. On that worker's row choose **Link account** and enter the e-mail address the worker signed up with.
4. Now `/labour/<that worker>` shows the real **Send Message** section instead of the demo popup.

## Check that it works (two browsers or one normal + one private window)
1. Customer account: open the linked worker's profile → **Send Message** → type → **Send**. The text "Message sent successfully!" appears only after the database confirmed the save. If anything fails, the dialog stays open with your text and the reason.
2. Customer → **Messages**: the conversation is listed; status shows Submitted / Delivered / Read.
3. Worker account: **Messages** → open the conversation → write a reply → **Send Reply** ("Reply sent." appears only after the save is confirmed).
4. Customer → Messages: the reply is there. A third account sees none of it.

## Troubleshooting
| You see | Cause / fix |
|---|---|
| The yellow "Messaging is not set up on this server yet" panel | Steps 1-5 above. Click "Check again" afterwards. |
| Still shown after applying | Run step 4 (`NOTIFY pgrst, 'reload schema';`), wait ~30 s, reload. Make sure you applied it to the project your `.env` points to. |
| "This worker cannot receive messages through BuildPro" | The profile is a demo, not verified, or has no linked account (see "Making a real conversation possible"). |
| "You do not have permission to do that." | Normally means you are not signed in as a participant. Re-run `messaging_check.sql`; a MISSING policy or RLS row must be fixed by re-running the migration. |
| "You are sending messages too quickly" | Limit of 30 messages per hour per user (set in the migration). |
| Migration error "column … does not exist" | An earlier migration is missing: see step 2. |
