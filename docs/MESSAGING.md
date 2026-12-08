# Worker messaging (Labour Directory -> Profile -> Send a Message)

> **CURRENT MODE: frontend-only demo.** The profile page uses `DemoMessageSection` (and the shared `SendMessageModal`) for EVERY profile:
> "Send Message" opens a modal; sending validates that the text is not empty, closes the modal and shows "Message submitted successfully!".
> Nothing is sent, stored or looked up (no Supabase call, no messaging RPC, no sign-in, no worker-account check) and nothing is
> delivered to anyone. The database-backed flow described below is kept intact (`SendMessageSection.tsx`, the migration, the RPCs, the
> inbox at `/messages`, admin account linking) and is restored by swapping `DemoMessageSection` for `SendMessageSection` in
> `src/pages/LabourProfile.tsx` (and re-adding its `canMessage` lookup via `fetchMessageableLabourIds`).


## User flow
Labour Directory (`/labour`, compact cards) -> click a card or "View Profile" -> worker page (`/labour/:id`, all available details)
-> "Send a Message" section at the bottom of that page. Its "Send Message" button opens a centered modal (worker name, textarea,
Send, Cancel/Close, Escape). The modal closes and the toast "Message sent successfully!" appears only after the server confirms the
message was stored; on failure the modal stays open with the typed text and an error. Signed-out visitors go through the normal
sign-in page, keep their draft, and return to the profile with the modal re-opened (nothing is sent automatically).
There is no message form on the directory cards.
Filters, sort and "Load more" are kept in the URL (`?q=&trade=&loc=&exp=&avail=&sort=&n=`), so Back returns to the same list.
Workers and customers read and reply in `/messages` (nav item "Messages" with an unread badge).

## Who can receive a message
A profile can receive messages only when ALL of these are true: an administrator linked it to a registered account
(`worker_accounts`), `is_demo = false` and `verification_status = 'verified'`. The 30 fictional demonstration profiles
(`is_demo = true`, `'sample'`) are therefore never messageable: a trigger refuses to link them (even via direct SQL) and
`send_worker_message` re-checks on every send. Their rows are not modified in any way.
Link a real worker (Admin -> Labour): verify the profile, then "Link account" and enter the e-mail of the worker's registered BuildPro
account ("Unlink account" stops new messages; history is kept). The worker must have signed up first.

## Database (migration `20261123000001_worker_messaging.sql`, additive)
`worker_accounts`, `conversations`, `messages`, view `labour_messageable` (ids only), functions `send_worker_message`,
`reply_in_conversation`, `list_my_conversations`, `unread_message_count`, `mark_messages_delivered`, `mark_conversation_read`,
`admin_link_worker_account`, `admin_unlink_worker_account` (+ internal `messaging_store`, `worker_accounts_guard`).
RLS: participants can SELECT their own conversations/messages; there are no INSERT/UPDATE/DELETE grants or policies, so every write
goes through a SECURITY DEFINER function that takes the sender from `auth.uid()`. Only the recipient can mark delivered/read.
Anonymous users have no access. Administrators cannot read message text. 1-2000 characters, whitespace trimmed, 30 messages/hour/sender.

## Message status - what the words mean
* **Submitted**: stored and visible in the worker's BuildPro inbox. "Message sent successfully!" means exactly this (the server
  returned the new message id); it does not claim the worker has seen it.
* **Delivered**: the worker's inbox actually loaded the message (set by the recipient's client). Shown as a status label on your own
  messages in the conversation view (Submitted / Delivered / Read).
* **Read**: the worker opened the conversation.
There is **no e-mail, SMS or push notification** and no realtime subscription: the inbox and the nav badge refresh by polling
(inbox every 30 s, badge every 60 s and when the tab becomes visible).

## Privacy
No phone number, WhatsApp number or e-mail is shown anywhere in the Labour Directory or profile page. The worker's account id is
never exposed to the browser. Fictional profile details (rating, completed jobs, "indicative wage", the disclaimer sentence inside
the stored description) are not displayed; the stored values are unchanged.
