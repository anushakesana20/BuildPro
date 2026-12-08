/*
# Profiles, roles, updated_at triggers and safe constraints

## What this migration does (all steps are idempotent and non-destructive)
1. Creates `profiles` (one row per auth user) with a `role` ('user' | 'admin').
2. Back-fills a profile for every EXISTING auth user (INSERT ... ON CONFLICT DO NOTHING) and creates profiles
   automatically for new sign-ups through a trigger on auth.users.
3. `is_admin()` helper used by RLS policies. Admins are created ONLY by a trusted server-side statement (see docs/SUPABASE_SETUP.md);
   a normal user can never change their own role (trigger `profiles_protect_role`).
4. Adds `updated_at` columns/triggers to existing tables.
5. Adds validation CHECK constraints as NOT VALID: they are enforced for every NEW or UPDATED row but do NOT scan or reject
   rows that already exist, so existing production data is untouched.
6. Adds ML-metadata columns to `cost_estimates` and helpful indexes.

## Safety
* No DROP TABLE, no TRUNCATE, no DELETE FROM, no data rewrites of existing rows.
* Previously applied migrations are not modified.
*/

-- ---------------------------------------------------------------------------------------------------------------------
-- generic updated_at trigger function
CREATE OR REPLACE FUNCTION public.set_updated_at()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  RETURN NEW;
END;
$$;

-- ---------------------------------------------------------------------------------------------------------------------
-- profiles
CREATE TABLE IF NOT EXISTS public.profiles (
  id uuid PRIMARY KEY REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL DEFAULT '' CHECK (char_length(full_name) <= 120),
  phone text CHECK (phone IS NULL OR phone ~ '^[0-9+() -]{6,20}$'),
  city text CHECK (city IS NULL OR char_length(city) <= 80),
  role text NOT NULL DEFAULT 'user' CHECK (role IN ('user', 'admin')),
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);

ALTER TABLE public.profiles ENABLE ROW LEVEL SECURITY;

-- Back-fill profiles for users that already exist (never overwrites an existing profile).
INSERT INTO public.profiles (id, full_name)
SELECT u.id, left(coalesce(u.raw_user_meta_data ->> 'full_name', u.raw_user_meta_data ->> 'name', ''), 120)
FROM auth.users u
ON CONFLICT (id) DO NOTHING;

-- is_admin(): SECURITY DEFINER so it can read profiles from inside other tables' policies without recursion.
CREATE OR REPLACE FUNCTION public.is_admin()
RETURNS boolean
LANGUAGE sql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
  SELECT EXISTS (SELECT 1 FROM public.profiles p WHERE p.id = auth.uid() AND p.role = 'admin');
$$;
REVOKE ALL ON FUNCTION public.is_admin() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.is_admin() TO anon, authenticated;

-- new users get a profile automatically (role is always 'user' here)
CREATE OR REPLACE FUNCTION public.handle_new_user()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  INSERT INTO public.profiles (id, full_name)
  VALUES (NEW.id, left(coalesce(NEW.raw_user_meta_data ->> 'full_name', NEW.raw_user_meta_data ->> 'name', ''), 120))
  ON CONFLICT (id) DO NOTHING;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS on_auth_user_created ON auth.users;
CREATE TRIGGER on_auth_user_created
  AFTER INSERT ON auth.users
  FOR EACH ROW EXECUTE FUNCTION public.handle_new_user();

-- a user can never promote themselves. Trusted server contexts (SQL editor / service role: auth.uid() IS NULL) and admins may.
CREATE OR REPLACE FUNCTION public.profiles_protect_role()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NEW.role IS DISTINCT FROM OLD.role AND auth.uid() IS NOT NULL AND NOT public.is_admin() THEN
    RAISE EXCEPTION 'Only an administrator can change a role' USING ERRCODE = '42501';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS profiles_protect_role ON public.profiles;
CREATE TRIGGER profiles_protect_role
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.profiles_protect_role();

DROP TRIGGER IF EXISTS profiles_set_updated_at ON public.profiles;
CREATE TRIGGER profiles_set_updated_at
  BEFORE UPDATE ON public.profiles
  FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

DROP POLICY IF EXISTS "profiles_select_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_select_own_or_admin" ON public.profiles FOR SELECT
  TO authenticated USING (id = auth.uid() OR public.is_admin());

-- inserting is normally done by the trigger; the policy only lets a user create THEIR OWN row with the 'user' role
DROP POLICY IF EXISTS "profiles_insert_own" ON public.profiles;
CREATE POLICY "profiles_insert_own" ON public.profiles FOR INSERT
  TO authenticated WITH CHECK (id = auth.uid() AND role = 'user');

DROP POLICY IF EXISTS "profiles_update_own_or_admin" ON public.profiles;
CREATE POLICY "profiles_update_own_or_admin" ON public.profiles FOR UPDATE
  TO authenticated USING (id = auth.uid() OR public.is_admin()) WITH CHECK (id = auth.uid() OR public.is_admin());

-- no DELETE policy: profiles are removed only through auth.users cascade.

-- ---------------------------------------------------------------------------------------------------------------------
-- updated_at on existing tables
ALTER TABLE public.projects        ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.floor_plans     ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.cost_estimates  ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();
ALTER TABLE public.labour          ADD COLUMN IF NOT EXISTS updated_at timestamptz NOT NULL DEFAULT now();

DROP TRIGGER IF EXISTS projects_set_updated_at ON public.projects;
CREATE TRIGGER projects_set_updated_at BEFORE UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS floor_plans_set_updated_at ON public.floor_plans;
CREATE TRIGGER floor_plans_set_updated_at BEFORE UPDATE ON public.floor_plans FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS cost_estimates_set_updated_at ON public.cost_estimates;
CREATE TRIGGER cost_estimates_set_updated_at BEFORE UPDATE ON public.cost_estimates FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
DROP TRIGGER IF EXISTS labour_set_updated_at ON public.labour;
CREATE TRIGGER labour_set_updated_at BEFORE UPDATE ON public.labour FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ML prediction metadata stored with an estimate (all optional)
ALTER TABLE public.cost_estimates ADD COLUMN IF NOT EXISTS model_source text;
ALTER TABLE public.cost_estimates ADD COLUMN IF NOT EXISTS model_version text;
ALTER TABLE public.cost_estimates ADD COLUMN IF NOT EXISTS prediction_metadata jsonb NOT NULL DEFAULT '{}'::jsonb;

-- ---------------------------------------------------------------------------------------------------------------------
-- validation constraints: NOT VALID = enforced for new/updated rows, existing rows are not scanned or rejected
DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_floors_range' AND conrelid = 'public.projects'::regclass) THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_floors_range CHECK (floors BETWEEN 1 AND 5) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_dimensions_nonnegative' AND conrelid = 'public.projects'::regclass) THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_dimensions_nonnegative
      CHECK (plot_length_ft >= 0 AND plot_width_ft >= 0 AND plot_area_sqft >= 0 AND buildable_area_sqft >= 0 AND builtup_area_sqft >= 0) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_status_known' AND conrelid = 'public.projects'::regclass) THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_status_known
      CHECK (status IN ('planning', 'estimated', 'in_progress', 'completed', 'archived')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'projects_name_length' AND conrelid = 'public.projects'::regclass) THEN
    ALTER TABLE public.projects ADD CONSTRAINT projects_name_length CHECK (char_length(name) BETWEEN 1 AND 120) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'floor_plans_floor_number_range' AND conrelid = 'public.floor_plans'::regclass) THEN
    ALTER TABLE public.floor_plans ADD CONSTRAINT floor_plans_floor_number_range CHECK (floor_number BETWEEN 0 AND 4) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'cost_estimates_nonnegative' AND conrelid = 'public.cost_estimates'::regclass) THEN
    ALTER TABLE public.cost_estimates ADD CONSTRAINT cost_estimates_nonnegative
      CHECK (material_cost >= 0 AND labour_cost >= 0 AND other_cost >= 0 AND total_cost >= 0) NOT VALID;
  END IF;
END
$$;

-- indexes
CREATE INDEX IF NOT EXISTS idx_projects_user_updated ON public.projects (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_floor_plans_project_floor ON public.floor_plans (project_id, floor_number);
CREATE INDEX IF NOT EXISTS idx_profiles_role ON public.profiles (role);
