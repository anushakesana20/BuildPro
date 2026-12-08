-- ============================================================================================================================
-- BuildPro worker registration: READ-ONLY diagnostic (reads system catalogs only; creates, changes and deletes NOTHING).
-- Supabase Dashboard -> SQL Editor -> New query -> paste -> Run.  Every row must say OK.
--   "0 prerequisite" MISSING -> an earlier migration is not applied.   "1..5" MISSING -> apply 20261124000001_worker_applications.sql
-- ============================================================================================================================
WITH
fn AS (SELECT p.proname AS name FROM pg_proc p JOIN pg_namespace n ON n.oid = p.pronamespace WHERE n.nspname = 'public'),
rel AS (SELECT c.relname AS name, c.relkind, c.relrowsecurity AS rls FROM pg_class c JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public'),
idx AS (SELECT indexname AS name FROM pg_indexes WHERE schemaname = 'public'),
pol AS (SELECT tablename AS t, policyname AS name FROM pg_policies WHERE schemaname = 'public'),
trg AS (SELECT tg.tgname AS name FROM pg_trigger tg JOIN pg_class c ON c.oid = tg.tgrelid JOIN pg_namespace n ON n.oid = c.relnamespace WHERE n.nspname = 'public' AND NOT tg.tgisinternal),
con AS (SELECT conname AS name FROM pg_constraint c JOIN pg_namespace n ON n.oid = c.connamespace WHERE n.nspname = 'public'),
checks(grp, kind, object, needed_for) AS (VALUES
  ('0 prerequisite', 'function', 'is_admin',                  '20261101000001_profiles_roles_timestamps_constraints.sql'),
  ('0 prerequisite', 'function', 'set_updated_at',            '20261101000001_profiles_roles_timestamps_constraints.sql'),
  ('0 prerequisite', 'table',    'labour',                    '20260920030144_create_buildpro_schema.sql'),
  ('0 prerequisite', 'view',     'labour_public',             '20261101000002_materials_labour_designs_updates.sql'),
  ('0 prerequisite', 'table',    'worker_accounts',           '20261123000001_worker_messaging.sql'),
  ('0 prerequisite', 'function', 'send_worker_message',       '20261123000001_worker_messaging.sql'),
  ('1 table',        'table',    'worker_applications',       '20261124000001_worker_applications.sql'),
  ('2 function',     'function', 'submit_worker_application',         '20261124000001_worker_applications.sql'),
  ('2 function',     'function', 'admin_approve_worker_application',  '20261124000001_worker_applications.sql'),
  ('2 function',     'function', 'admin_reject_worker_application',   '20261124000001_worker_applications.sql'),
  ('3 RLS enabled',  'rls',      'worker_applications',       '20261124000001_worker_applications.sql'),
  ('3 RLS policy',   'policy',   'worker_applications.worker_applications_read', '20261124000001_worker_applications.sql'),
  ('4 index',        'index',    'worker_applications_one_active_per_user', '20261124000001_worker_applications.sql'),
  ('4 index',        'index',    'worker_applications_status_idx',          '20261124000001_worker_applications.sql'),
  ('4 index',        'index',    'worker_applications_user_idx',            '20261124000001_worker_applications.sql'),
  ('5 trigger',      'trigger',  'worker_applications_set_updated_at',      '20261124000001_worker_applications.sql'),
  ('5 constraint',   'constraint','worker_applications_status_known',         '20261124000001_worker_applications.sql'),
  ('5 constraint',   'constraint','worker_applications_experience_range',     '20261124000001_worker_applications.sql'),
  ('5 constraint',   'constraint','worker_applications_availability_known',   '20261124000001_worker_applications.sql'),
  ('5 constraint',   'constraint','worker_applications_phone_format',         '20261124000001_worker_applications.sql'),
  ('5 constraint',   'constraint','worker_applications_text_lengths',         '20261124000001_worker_applications.sql'),
  ('5 constraint',   'constraint','worker_applications_reject_needs_reason',  '20261124000001_worker_applications.sql')
)
SELECT c.grp AS "group", c.kind, c.object,
       CASE WHEN CASE c.kind
         WHEN 'function'   THEN EXISTS (SELECT 1 FROM fn  WHERE fn.name = c.object)
         WHEN 'table'      THEN EXISTS (SELECT 1 FROM rel WHERE rel.name = c.object AND rel.relkind IN ('r', 'p'))
         WHEN 'view'       THEN EXISTS (SELECT 1 FROM rel WHERE rel.name = c.object AND rel.relkind IN ('v', 'm'))
         WHEN 'rls'        THEN EXISTS (SELECT 1 FROM rel WHERE rel.name = c.object AND rel.rls)
         WHEN 'index'      THEN EXISTS (SELECT 1 FROM idx WHERE idx.name = c.object)
         WHEN 'policy'     THEN EXISTS (SELECT 1 FROM pol WHERE pol.t = split_part(c.object, '.', 1) AND pol.name = split_part(c.object, '.', 2))
         WHEN 'trigger'    THEN EXISTS (SELECT 1 FROM trg WHERE trg.name = c.object)
         WHEN 'constraint' THEN EXISTS (SELECT 1 FROM con WHERE con.name = c.object)
       END THEN 'OK' ELSE 'MISSING' END AS status,
       c.needed_for AS "needed for (migration file)"
FROM checks c
ORDER BY c.grp, c.object;
