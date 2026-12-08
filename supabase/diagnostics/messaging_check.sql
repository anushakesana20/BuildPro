-- ============================================================================================================================
-- BuildPro Messages: READ-ONLY diagnostic.  It only reads the system catalogs: it creates, changes and deletes NOTHING.
-- Paste it into Supabase Dashboard -> SQL Editor -> New query -> Run.
-- Every row says OK or MISSING. Messages works only when there are no MISSING rows.
--   * Rows in the group "0 prerequisite" MISSING  -> an EARLIER migration was not applied (named in the "needed for" column).
--   * Rows in the group "1..5" MISSING            -> apply supabase/migrations/20261123000001_worker_messaging.sql (see docs/MESSAGES_SETUP.md).
-- ============================================================================================================================
WITH
fn AS (SELECT p.proname AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'),
rel AS (SELECT c.relname AS name, c.relkind, c.relrowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'),
col AS (SELECT table_name AS t, column_name AS c FROM information_schema.columns WHERE table_schema = 'public'),
idx AS (SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public'),
pol AS (SELECT tablename AS t, policyname AS name FROM pg_policies WHERE schemaname = 'public'),
trg AS (SELECT tg.tgname AS name FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT tg.tgisinternal),
con AS (SELECT conname AS name FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public'),
checks(grp, kind, object, needed_for) AS (VALUES
  ('0 prerequisite', 'table',    'profiles',                   '20261101000001_profiles_roles_timestamps_constraints.sql'),
  ('0 prerequisite', 'column',   'profiles.full_name',         '20261101000001_profiles_roles_timestamps_constraints.sql'),
  ('0 prerequisite', 'function', 'is_admin',                   '20261101000001_profiles_roles_timestamps_constraints.sql'),
  ('0 prerequisite', 'function', 'set_updated_at',             '20261101000001_profiles_roles_timestamps_constraints.sql'),
  ('0 prerequisite', 'table',    'labour',                     '20260920030144_create_buildpro_schema.sql'),
  ('0 prerequisite', 'column',   'labour.is_demo',             '20260920030144_create_buildpro_schema.sql'),
  ('0 prerequisite', 'column',   'labour.trade',               '20260921050535_expand_labour_directory.sql'),
  ('0 prerequisite', 'column',   'labour.verification_status', '20260921050535_expand_labour_directory.sql'),
  ('1 table / view', 'table',    'worker_accounts',            '20261123000001_worker_messaging.sql'),
  ('1 table / view', 'table',    'conversations',              '20261123000001_worker_messaging.sql'),
  ('1 table / view', 'table',    'messages',                   '20261123000001_worker_messaging.sql'),
  ('1 table / view', 'view',     'labour_messageable',         '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'worker_accounts_guard',      '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'messaging_store',            '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'send_worker_message',        '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'reply_in_conversation',      '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'list_my_conversations',      '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'unread_message_count',       '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'mark_messages_delivered',    '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'mark_conversation_read',     '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'admin_link_worker_account',  '20261123000001_worker_messaging.sql'),
  ('2 function',     'function', 'admin_unlink_worker_account','20261123000001_worker_messaging.sql'),
  ('3 RLS enabled',  'rls',      'worker_accounts',            '20261123000001_worker_messaging.sql'),
  ('3 RLS enabled',  'rls',      'conversations',              '20261123000001_worker_messaging.sql'),
  ('3 RLS enabled',  'rls',      'messages',                   '20261123000001_worker_messaging.sql'),
  ('3 RLS policy',   'policy',   'worker_accounts.worker_accounts_read',              '20261123000001_worker_messaging.sql'),
  ('3 RLS policy',   'policy',   'conversations.conversations_participants_read',     '20261123000001_worker_messaging.sql'),
  ('3 RLS policy',   'policy',   'messages.messages_participants_read',               '20261123000001_worker_messaging.sql'),
  ('4 index',        'index',    'conversations_customer_idx', '20261123000001_worker_messaging.sql'),
  ('4 index',        'index',    'conversations_worker_idx',   '20261123000001_worker_messaging.sql'),
  ('4 index',        'index',    'messages_conversation_idx',  '20261123000001_worker_messaging.sql'),
  ('4 index',        'index',    'messages_recipient_idx',     '20261123000001_worker_messaging.sql'),
  ('4 index',        'index',    'messages_sender_recent_idx', '20261123000001_worker_messaging.sql'),
  ('5 trigger',      'trigger',  'worker_accounts_guard_trg',  '20261123000001_worker_messaging.sql'),
  ('5 trigger',      'trigger',  'conversations_set_updated_at','20261123000001_worker_messaging.sql'),
  ('5 constraint',   'constraint','conversations_unique_thread','20261123000001_worker_messaging.sql'),
  ('5 constraint',   'constraint','conversations_distinct_parties','20261123000001_worker_messaging.sql'),
  ('5 constraint',   'constraint','messages_body_length',      '20261123000001_worker_messaging.sql'),
  ('5 constraint',   'constraint','messages_status_known',     '20261123000001_worker_messaging.sql'),
  ('5 constraint',   'constraint','messages_distinct_parties', '20261123000001_worker_messaging.sql')
)
SELECT c.grp AS "group", c.kind, c.object,
       CASE WHEN CASE c.kind
         WHEN 'function'   THEN EXISTS (SELECT 1 FROM fn  WHERE fn.name = c.object)
         WHEN 'table'      THEN EXISTS (SELECT 1 FROM rel WHERE rel.name = c.object AND rel.relkind IN ('r', 'p'))
         WHEN 'view'       THEN EXISTS (SELECT 1 FROM rel WHERE rel.name = c.object AND rel.relkind IN ('v', 'm'))
         WHEN 'rls'        THEN EXISTS (SELECT 1 FROM rel WHERE rel.name = c.object AND rel.rls)
         WHEN 'column'     THEN EXISTS (SELECT 1 FROM col WHERE col.t = split_part(c.object, '.', 1) AND col.c = split_part(c.object, '.', 2))
         WHEN 'index'      THEN EXISTS (SELECT 1 FROM idx WHERE idx.name = c.object)
         WHEN 'policy'     THEN EXISTS (SELECT 1 FROM pol WHERE pol.t = split_part(c.object, '.', 1) AND pol.name = split_part(c.object, '.', 2))
         WHEN 'trigger'    THEN EXISTS (SELECT 1 FROM trg WHERE trg.name = c.object)
         WHEN 'constraint' THEN EXISTS (SELECT 1 FROM con WHERE con.name = c.object)
       END THEN 'OK' ELSE 'MISSING' END AS status,
       c.needed_for AS "needed for (migration file)"
FROM checks c
ORDER BY c.grp, c.object;
