/*
# Worker messaging (private conversations between a customer and a registered worker)

Purely additive. No DROP / TRUNCATE / DELETE / UPDATE of existing data; existing tables, views, functions and policies are untouched
(public.labour and public.labour_public are not modified; the 30 fictional demonstration profiles are not touched).

## New objects
* `worker_accounts`   links ONE labour profile to ONE registered auth user. Only an administrator can create/remove a link (RPC below).
                      A profile can only be linked when it is genuine: is_demo = false AND verification_status = 'verified'
                      (enforced by a trigger, so it also holds for direct SQL). Demo/sample profiles can therefore never receive messages.
* `labour_messageable` view: ids of profiles that currently have a genuine linked account (no user ids exposed).
* `conversations`     one thread per (customer, worker profile, worker account).
* `messages`          the messages. status: submitted -> delivered -> read.
                        submitted  = stored and visible in the recipient's BuildPro inbox
                        delivered  = the recipient's inbox actually loaded it (set by the recipient only)
                        read       = the recipient opened the conversation (set by the recipient only)
                      There is no e-mail / SMS / push notification: "delivered" only ever means "received in the inbox".

## Security
* RLS enabled; only SELECT policies, for participants. Direct INSERT/UPDATE/DELETE are revoked: every write goes through a
  SECURITY DEFINER function that takes the sender from auth.uid() (nobody can impersonate another sender or choose the recipient).
* Only the recipient can mark messages delivered/read. Anonymous users have no access. Administrators get no access to message text.
* Message text is trimmed and limited to 1-2000 characters (also enforced by CHECK constraints). Sending is limited to 30 messages per hour.
*/

-- ===== worker_accounts =====
CREATE TABLE IF NOT EXISTS public.worker_accounts (
  labour_id uuid PRIMARY KEY REFERENCES public.labour(id) ON DELETE CASCADE,
  user_id uuid NOT NULL UNIQUE REFERENCES auth.users(id) ON DELETE CASCADE,
  linked_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  linked_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.worker_accounts ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "worker_accounts_read" ON public.worker_accounts;
CREATE POLICY "worker_accounts_read" ON public.worker_accounts FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

-- Only genuine (non-demo, administrator-verified) profiles can be linked to an account.
CREATE OR REPLACE FUNCTION public.worker_accounts_guard()
RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_demo boolean; v_status text;
BEGIN
  SELECT is_demo, verification_status INTO v_demo, v_status FROM public.labour WHERE id = NEW.labour_id;
  IF NOT FOUND THEN RAISE EXCEPTION 'Labour profile not found' USING ERRCODE = 'P0002'; END IF;
  IF v_demo OR v_status IS DISTINCT FROM 'verified' THEN
    RAISE EXCEPTION 'Only genuine, administrator-verified worker profiles can be linked to an account' USING ERRCODE = '22023';
  END IF;
  RETURN NEW;
END
$$;
DROP TRIGGER IF EXISTS worker_accounts_guard_trg ON public.worker_accounts;
CREATE TRIGGER worker_accounts_guard_trg BEFORE INSERT OR UPDATE ON public.worker_accounts
  FOR EACH ROW EXECUTE FUNCTION public.worker_accounts_guard();

-- Public list of profiles that can currently receive messages (ids only).
CREATE OR REPLACE VIEW public.labour_messageable AS
SELECT wa.labour_id
FROM public.worker_accounts wa
JOIN public.labour l ON l.id = wa.labour_id
WHERE NOT l.is_demo AND l.verification_status = 'verified';
COMMENT ON VIEW public.labour_messageable IS 'Labour profiles with a genuine linked worker account. Exposes ids only.';
GRANT SELECT ON public.labour_messageable TO anon, authenticated;

-- ===== conversations / messages =====
CREATE TABLE IF NOT EXISTS public.conversations (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  customer_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  worker_labour_id uuid NOT NULL REFERENCES public.labour(id) ON DELETE CASCADE,
  worker_user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  last_message_at timestamptz NOT NULL DEFAULT now(),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT conversations_distinct_parties CHECK (customer_id <> worker_user_id),
  CONSTRAINT conversations_unique_thread UNIQUE (customer_id, worker_labour_id, worker_user_id)
);
CREATE INDEX IF NOT EXISTS conversations_customer_idx ON public.conversations (customer_id, last_message_at DESC);
CREATE INDEX IF NOT EXISTS conversations_worker_idx ON public.conversations (worker_user_id, last_message_at DESC);

CREATE TABLE IF NOT EXISTS public.messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  conversation_id uuid NOT NULL REFERENCES public.conversations(id) ON DELETE CASCADE,
  sender_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  recipient_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  body text NOT NULL,
  status text NOT NULL DEFAULT 'submitted',
  created_at timestamptz NOT NULL DEFAULT now(),
  delivered_at timestamptz,
  read_at timestamptz,
  CONSTRAINT messages_body_length CHECK (char_length(body) BETWEEN 1 AND 2000 AND body = regexp_replace(body, '^\s+|\s+$', '', 'g')),
  CONSTRAINT messages_status_known CHECK (status IN ('submitted', 'delivered', 'read')),
  CONSTRAINT messages_distinct_parties CHECK (sender_id <> recipient_id)
);
CREATE INDEX IF NOT EXISTS messages_conversation_idx ON public.messages (conversation_id, created_at);
CREATE INDEX IF NOT EXISTS messages_recipient_idx ON public.messages (recipient_id, status);
CREATE INDEX IF NOT EXISTS messages_sender_recent_idx ON public.messages (sender_id, created_at);

ALTER TABLE public.conversations ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "conversations_participants_read" ON public.conversations;
CREATE POLICY "conversations_participants_read" ON public.conversations FOR SELECT TO authenticated
  USING (customer_id = auth.uid() OR worker_user_id = auth.uid());

DROP POLICY IF EXISTS "messages_participants_read" ON public.messages;
CREATE POLICY "messages_participants_read" ON public.messages FOR SELECT TO authenticated
  USING (sender_id = auth.uid() OR recipient_id = auth.uid());

-- Reads only. All writes go through the functions below.
REVOKE ALL ON public.worker_accounts, public.conversations, public.messages FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.worker_accounts, public.conversations, public.messages FROM authenticated;
GRANT SELECT ON public.worker_accounts, public.conversations, public.messages TO authenticated;

DROP TRIGGER IF EXISTS conversations_set_updated_at ON public.conversations;
CREATE TRIGGER conversations_set_updated_at BEFORE UPDATE ON public.conversations FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ===== internal helper: validate + store one message =====
CREATE OR REPLACE FUNCTION public.messaging_store(p_conversation_id uuid, p_sender uuid, p_recipient uuid, p_body text)
RETURNS public.messages LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_msg public.messages; v_body text := regexp_replace(coalesce(p_body, ''), '^\s+|\s+$', '', 'g');   -- trims spaces, tabs and newlines (btrim only trims spaces)
BEGIN
  IF char_length(v_body) = 0 THEN RAISE EXCEPTION 'Message cannot be empty' USING ERRCODE = '22023'; END IF;
  IF char_length(v_body) > 2000 THEN RAISE EXCEPTION 'Message is too long (maximum 2000 characters)' USING ERRCODE = '22023'; END IF;
  IF (SELECT count(*) FROM public.messages WHERE sender_id = p_sender AND created_at > now() - interval '1 hour') >= 30 THEN
    RAISE EXCEPTION 'You are sending messages too quickly. Please try again later.' USING ERRCODE = '22023';
  END IF;
  INSERT INTO public.messages (conversation_id, sender_id, recipient_id, body, status)
  VALUES (p_conversation_id, p_sender, p_recipient, v_body, 'submitted') RETURNING * INTO v_msg;
  UPDATE public.conversations SET last_message_at = v_msg.created_at WHERE id = p_conversation_id;
  RETURN v_msg;
END
$$;
REVOKE ALL ON FUNCTION public.messaging_store(uuid, uuid, uuid, text) FROM PUBLIC;

-- ===== customer starts / continues a thread with a worker profile =====
CREATE OR REPLACE FUNCTION public.send_worker_message(p_labour_id uuid, p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); v_worker uuid; v_conv uuid; v_msg public.messages;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000'; END IF;
  SELECT wa.user_id INTO v_worker
  FROM public.worker_accounts wa JOIN public.labour l ON l.id = wa.labour_id
  WHERE wa.labour_id = p_labour_id AND NOT l.is_demo AND l.verification_status = 'verified';
  IF v_worker IS NULL THEN RAISE EXCEPTION 'This worker cannot receive messages through BuildPro' USING ERRCODE = '22023'; END IF;
  IF v_worker = v_uid THEN RAISE EXCEPTION 'You cannot send a message to yourself' USING ERRCODE = '22023'; END IF;

  INSERT INTO public.conversations (customer_id, worker_labour_id, worker_user_id)
  VALUES (v_uid, p_labour_id, v_worker)
  ON CONFLICT ON CONSTRAINT conversations_unique_thread DO UPDATE SET last_message_at = now()
  RETURNING id INTO v_conv;

  v_msg := public.messaging_store(v_conv, v_uid, v_worker, p_body);
  RETURN jsonb_build_object('conversation_id', v_conv, 'message_id', v_msg.id, 'status', v_msg.status, 'created_at', v_msg.created_at);
END
$$;

-- ===== reply inside an existing thread (either participant) =====
CREATE OR REPLACE FUNCTION public.reply_in_conversation(p_conversation_id uuid, p_body text)
RETURNS jsonb LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_uid uuid := auth.uid(); c public.conversations; v_to uuid; v_msg public.messages;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000'; END IF;
  SELECT * INTO c FROM public.conversations WHERE id = p_conversation_id AND (customer_id = v_uid OR worker_user_id = v_uid);
  IF NOT FOUND THEN RAISE EXCEPTION 'Conversation not found' USING ERRCODE = 'P0002'; END IF;
  -- the profile must still be genuine and still linked to the same account
  IF NOT EXISTS (SELECT 1 FROM public.worker_accounts wa JOIN public.labour l ON l.id = wa.labour_id
                 WHERE wa.labour_id = c.worker_labour_id AND wa.user_id = c.worker_user_id AND NOT l.is_demo AND l.verification_status = 'verified') THEN
    RAISE EXCEPTION 'This conversation can no longer receive messages' USING ERRCODE = '22023';
  END IF;
  v_to := CASE WHEN v_uid = c.customer_id THEN c.worker_user_id ELSE c.customer_id END;
  v_msg := public.messaging_store(c.id, v_uid, v_to, p_body);
  RETURN jsonb_build_object('conversation_id', c.id, 'message_id', v_msg.id, 'status', v_msg.status, 'created_at', v_msg.created_at);
END
$$;

-- ===== inbox =====
CREATE OR REPLACE FUNCTION public.list_my_conversations()
RETURNS TABLE (conversation_id uuid, my_role text, other_name text, labour_id uuid, trade text, last_message text,
               last_message_at timestamptz, last_sender_is_me boolean, unread_count integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT c.id,
         CASE WHEN c.customer_id = auth.uid() THEN 'customer' ELSE 'worker' END,
         CASE WHEN c.customer_id = auth.uid() THEN l.name
              ELSE coalesce(nullif(btrim(p.full_name), ''), 'BuildPro user') END,
         c.worker_labour_id,
         coalesce(l.trade, l.category),
         left(lm.body, 140), c.last_message_at, (lm.sender_id = auth.uid()),
         (SELECT count(*)::int FROM public.messages m WHERE m.conversation_id = c.id AND m.recipient_id = auth.uid() AND m.status <> 'read')
  FROM public.conversations c
  JOIN public.labour l ON l.id = c.worker_labour_id
  LEFT JOIN public.profiles p ON p.id = c.customer_id
  LEFT JOIN LATERAL (SELECT body, sender_id FROM public.messages m WHERE m.conversation_id = c.id ORDER BY m.created_at DESC LIMIT 1) lm ON true
  WHERE auth.uid() IS NOT NULL AND (c.customer_id = auth.uid() OR c.worker_user_id = auth.uid())
  ORDER BY c.last_message_at DESC
$$;

CREATE OR REPLACE FUNCTION public.unread_message_count()
RETURNS integer LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public, pg_temp AS $$
  SELECT CASE WHEN auth.uid() IS NULL THEN 0
              ELSE (SELECT count(*)::int FROM public.messages WHERE recipient_id = auth.uid() AND status <> 'read') END
$$;

-- The recipient's inbox has loaded these messages -> they are now genuinely "delivered".
CREATE OR REPLACE FUNCTION public.mark_messages_delivered()
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000'; END IF;
  UPDATE public.messages SET status = 'delivered', delivered_at = now() WHERE recipient_id = auth.uid() AND status = 'submitted';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;

CREATE OR REPLACE FUNCTION public.mark_conversation_read(p_conversation_id uuid)
RETURNS integer LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE n integer;
BEGIN
  IF auth.uid() IS NULL THEN RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000'; END IF;
  UPDATE public.messages SET status = 'read', read_at = now(), delivered_at = coalesce(delivered_at, now())
  WHERE conversation_id = p_conversation_id AND recipient_id = auth.uid() AND status <> 'read';
  GET DIAGNOSTICS n = ROW_COUNT;
  RETURN n;
END
$$;

-- ===== administrator links / unlinks a registered account to a genuine worker profile =====
CREATE OR REPLACE FUNCTION public.admin_link_worker_account(p_labour_id uuid, p_email text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE v_user uuid;
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501'; END IF;
  SELECT id INTO v_user FROM auth.users WHERE lower(email) = lower(btrim(coalesce(p_email, ''))) LIMIT 1;
  IF v_user IS NULL THEN RAISE EXCEPTION 'No registered BuildPro account uses that e-mail address' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.worker_accounts (labour_id, user_id, linked_by) VALUES (p_labour_id, v_user, auth.uid())
  ON CONFLICT (labour_id) DO UPDATE SET user_id = EXCLUDED.user_id, linked_by = EXCLUDED.linked_by, linked_at = now();
END
$$;

CREATE OR REPLACE FUNCTION public.admin_unlink_worker_account(p_labour_id uuid)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501'; END IF;
  DELETE FROM public.worker_accounts WHERE labour_id = p_labour_id;
END
$$;

-- ===== execute permissions =====
REVOKE ALL ON FUNCTION public.send_worker_message(uuid, text), public.reply_in_conversation(uuid, text), public.list_my_conversations(),
  public.unread_message_count(), public.mark_messages_delivered(), public.mark_conversation_read(uuid),
  public.admin_link_worker_account(uuid, text), public.admin_unlink_worker_account(uuid), public.worker_accounts_guard() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.send_worker_message(uuid, text), public.reply_in_conversation(uuid, text), public.list_my_conversations(),
  public.unread_message_count(), public.mark_messages_delivered(), public.mark_conversation_read(uuid),
  public.admin_link_worker_account(uuid, text), public.admin_unlink_worker_account(uuid) TO authenticated;
