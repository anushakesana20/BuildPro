-- MANUAL verification of Row Level Security. Run in the Supabase SQL editor AFTER applying the migrations.
-- NOT executed during development (no database was available): treat every expectation below as UNVERIFIED until you run it.
-- Replace the two UUIDs with real auth.users ids of two test accounts (A = owner, B = another user).
-- Everything runs inside a transaction that is rolled back, so no data is changed.

begin;
  -- helper: act as a given user
  create or replace function pg_temp.act_as(uid uuid) returns void language plpgsql as $$
  begin
    perform set_config('request.jwt.claims', json_build_object('sub', uid, 'role', 'authenticated')::text, true);
    perform set_config('role', 'authenticated', true);
  end $$;

  -- A creates a project through the transactional function
  select pg_temp.act_as('00000000-0000-0000-0000-00000000000A');
  select public.save_project_bundle(
    '{"name":"RLS test","floors":1,"house_type":"2 BHK","plot_length_ft":40,"plot_width_ft":60}'::jsonb,
    '[{"version":2,"rooms":[]}]'::jsonb, null) as project_id \gset
  -- EXPECT: one row
  select count(*) as a_sees_own from public.projects where id = :'project_id';

  -- B must NOT see it, update it, delete it, or overwrite it through the function
  select pg_temp.act_as('00000000-0000-0000-0000-00000000000B');
  select count(*) as b_sees_a_project from public.projects where id = :'project_id';            -- EXPECT 0
  update public.projects set name = 'hacked' where id = :'project_id';                           -- EXPECT 0 rows
  delete from public.projects where id = :'project_id';                                          -- EXPECT 0 rows
  select count(*) as b_sees_a_floor_plans from public.floor_plans where project_id = :'project_id';  -- EXPECT 0
  -- EXPECT: ERROR 'Project not found or not owned by you'
  select public.save_project_bundle(json_build_object('id', :'project_id', 'name','x','floors',1)::jsonb, '[{"version":2}]'::jsonb, null);

rollback;

-- Admin-only objects (run as a normal user: all of these must fail or return nothing)
begin;
  select set_config('request.jwt.claims', '{"sub":"00000000-0000-0000-0000-00000000000B","role":"authenticated"}', true);
  select set_config('role', 'authenticated', true);
  select public.admin_platform_stats();                          -- EXPECT ERROR: Administrator access required
  insert into public.materials (name, unit, current_rate) values ('x','y',1);   -- EXPECT ERROR: row-level security
  update public.profiles set role = 'admin' where id = '00000000-0000-0000-0000-00000000000B';  -- EXPECT ERROR: Only an administrator can change a role
  select count(*) from public.labour;                            -- EXPECT 0 (unverified rows are hidden; use labour_public)
  select count(*) filter (where contact is not null) as contacts_exposed_for_sample_rows from public.labour_public where is_demo;  -- EXPECT 0
rollback;
