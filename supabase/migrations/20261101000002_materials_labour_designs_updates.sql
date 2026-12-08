/*
# Materials rates, labour verification, saved designs, project history, contact messages, rate limiting

## Materials
`materials` holds editable rates (name, unit, current_rate, location, rate_source, rate_updated_at). NO live market feed exists:
the seeded rows are BuildPro PLANNING DEFAULTS (`is_market_verified = false`, source says so). Administrators edit them.

## Labour
* Existing rows are kept exactly as they are (no delete, no rewrite). Rows flagged is_demo / verification_status = 'sample' are
  SAMPLE records: their phone number is never exposed through the public view.
* Public access goes through the `labour_public` view. A contact number is returned ONLY for rows that an administrator marked
  verification_status = 'verified' AND is_demo = false.
* The old "anyone can read the whole labour table" policy is replaced by: verified rows readable by everyone, everything by admins.

## Other tables
saved_house_designs (owner-only), project_updates (append-only history, written by triggers), contact_messages (insert-only for the
public, readable by admins), api_rate_limits (no direct access; used by check_rate_limit()).

## Safety
No DROP TABLE / TRUNCATE / DELETE FROM of existing data. Every CREATE is guarded (IF NOT EXISTS / OR REPLACE / DO-block checks).
*/

-- ---------------------------------------------------------------------------------------------------------------------
-- materials
CREATE TABLE IF NOT EXISTS public.materials (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK (char_length(name) BETWEEN 1 AND 80),
  category text NOT NULL DEFAULT 'general' CHECK (char_length(category) <= 40),
  unit text NOT NULL CHECK (char_length(unit) BETWEEN 1 AND 40),
  current_rate numeric(12, 2) NOT NULL CHECK (current_rate >= 0),
  location text NOT NULL DEFAULT 'Default (not location-specific)' CHECK (char_length(location) BETWEEN 1 AND 80),
  rate_source text NOT NULL DEFAULT 'unspecified' CHECK (char_length(rate_source) BETWEEN 1 AND 200),
  is_market_verified boolean NOT NULL DEFAULT false,
  rate_updated_at timestamptz NOT NULL DEFAULT now(),
  is_active boolean NOT NULL DEFAULT true,
  updated_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT materials_name_location_key UNIQUE (name, location)
);

ALTER TABLE public.materials ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "materials_read_active" ON public.materials;
CREATE POLICY "materials_read_active" ON public.materials FOR SELECT
  TO anon, authenticated USING (is_active OR public.is_admin());

DROP POLICY IF EXISTS "materials_admin_insert" ON public.materials;
CREATE POLICY "materials_admin_insert" ON public.materials FOR INSERT
  TO authenticated WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "materials_admin_update" ON public.materials;
CREATE POLICY "materials_admin_update" ON public.materials FOR UPDATE
  TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());

DROP POLICY IF EXISTS "materials_admin_delete" ON public.materials;
CREATE POLICY "materials_admin_delete" ON public.materials FOR DELETE
  TO authenticated USING (public.is_admin());

-- stamp who/when on every change (rate_updated_at moves only when the rate itself changes)
CREATE OR REPLACE FUNCTION public.materials_stamp()
RETURNS trigger
LANGUAGE plpgsql
AS $$
BEGIN
  NEW.updated_at := now();
  NEW.updated_by := auth.uid();
  IF TG_OP = 'INSERT' OR NEW.current_rate IS DISTINCT FROM OLD.current_rate THEN
    NEW.rate_updated_at := now();
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS materials_stamp ON public.materials;
CREATE TRIGGER materials_stamp BEFORE INSERT OR UPDATE ON public.materials FOR EACH ROW EXECUTE FUNCTION public.materials_stamp();

-- Seed: the BuildPro planning defaults already used by the app's estimator. NOT market quotes, clearly labelled as such.
INSERT INTO public.materials (name, category, unit, current_rate, location, rate_source, is_market_verified) VALUES
  ('Cement',                'binding',    'bag (50 kg)',        400, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Steel (TMT)',           'structural', 'kg',                  75, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Bricks / Blocks',       'masonry',    'piece',                8, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Sand',                  'aggregate',  'cubic ft',            60, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Aggregate',             'aggregate',  'cubic ft',            45, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Paint',                 'finishing',  'litre',              350, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Tiles / Flooring',      'finishing',  'sq ft',               60, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Electrical materials',  'services',   'per sq ft built-up',  70, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false),
  ('Plumbing materials',    'services',   'per sq ft built-up',  50, 'Default (not location-specific)', 'BuildPro planning default - not a market quote', false)
ON CONFLICT (name, location) DO NOTHING;

CREATE INDEX IF NOT EXISTS idx_materials_name ON public.materials (name);
CREATE INDEX IF NOT EXISTS idx_materials_location ON public.materials (location);

-- ---------------------------------------------------------------------------------------------------------------------
-- labour: verification workflow (existing rows untouched)
ALTER TABLE public.labour ADD COLUMN IF NOT EXISTS verified_at timestamptz;
ALTER TABLE public.labour ADD COLUMN IF NOT EXISTS verified_by uuid REFERENCES auth.users(id) ON DELETE SET NULL;
ALTER TABLE public.labour ADD COLUMN IF NOT EXISTS verification_notes text;

DO $$
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'labour_verification_status_known' AND conrelid = 'public.labour'::regclass) THEN
    ALTER TABLE public.labour ADD CONSTRAINT labour_verification_status_known
      CHECK (verification_status IN ('sample', 'pending', 'verified', 'rejected')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'labour_availability_known' AND conrelid = 'public.labour'::regclass) THEN
    ALTER TABLE public.labour ADD CONSTRAINT labour_availability_known
      CHECK (availability IN ('Available', 'Busy', 'Unavailable')) NOT VALID;
  END IF;
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'labour_experience_range' AND conrelid = 'public.labour'::regclass) THEN
    ALTER TABLE public.labour ADD CONSTRAINT labour_experience_range CHECK (experience BETWEEN 0 AND 70 AND rating BETWEEN 0 AND 5) NOT VALID;
  END IF;
  -- a record cannot be 'verified' and a demo record at the same time
  IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conname = 'labour_verified_not_demo' AND conrelid = 'public.labour'::regclass) THEN
    ALTER TABLE public.labour ADD CONSTRAINT labour_verified_not_demo CHECK (NOT (is_demo AND verification_status = 'verified')) NOT VALID;
  END IF;
END
$$;

-- Replace the "everyone reads everything" policy with: verified rows public, everything for admins.
DROP POLICY IF EXISTS "read_labour" ON public.labour;

DROP POLICY IF EXISTS "labour_read_verified" ON public.labour;
CREATE POLICY "labour_read_verified" ON public.labour FOR SELECT
  TO anon, authenticated USING (verification_status = 'verified' AND NOT is_demo);

DROP POLICY IF EXISTS "labour_admin_read" ON public.labour;
CREATE POLICY "labour_admin_read" ON public.labour FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "labour_admin_insert" ON public.labour;
CREATE POLICY "labour_admin_insert" ON public.labour FOR INSERT TO authenticated WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "labour_admin_update" ON public.labour;
CREATE POLICY "labour_admin_update" ON public.labour FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
DROP POLICY IF EXISTS "labour_admin_delete" ON public.labour;
CREATE POLICY "labour_admin_delete" ON public.labour FOR DELETE TO authenticated USING (public.is_admin());

-- Public listing view: sample/demo/unverified rows are visible, but WITHOUT a contact number.
-- (A view owned by the migration role reads the table regardless of the restrictive policies above; that is intended.)
CREATE OR REPLACE VIEW public.labour_public AS
SELECT
  l.id,
  l.name,
  l.category,
  l.trade,
  l.location,
  l.experience,
  l.rating,
  l.completed_jobs,
  l.availability,
  l.description,
  l.profile_photo,
  l.is_demo,
  l.verification_status,
  (l.verification_status = 'verified' AND NOT l.is_demo) AS is_verified,
  CASE WHEN l.verification_status = 'verified' AND NOT l.is_demo THEN l.contact ELSE NULL END AS contact,
  l.verified_at,
  l.created_at
FROM public.labour l
WHERE l.verification_status IN ('sample', 'verified');
COMMENT ON VIEW public.labour_public IS 'Public labour directory. Contact numbers are returned only for admin-verified, non-demo records.';
GRANT SELECT ON public.labour_public TO anon, authenticated;

CREATE INDEX IF NOT EXISTS idx_labour_location ON public.labour (location);
CREATE INDEX IF NOT EXISTS idx_labour_verification ON public.labour (verification_status);

-- ---------------------------------------------------------------------------------------------------------------------
-- saved_house_designs (private to the owner)
CREATE TABLE IF NOT EXISTS public.saved_house_designs (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE CASCADE,
  project_id uuid REFERENCES public.projects(id) ON DELETE SET NULL,
  name text NOT NULL DEFAULT 'Saved design' CHECK (char_length(name) BETWEEN 1 AND 120),
  house_type text NOT NULL CHECK (char_length(house_type) BETWEEN 1 AND 80),
  design_data jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.saved_house_designs ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "designs_select_own" ON public.saved_house_designs;
CREATE POLICY "designs_select_own" ON public.saved_house_designs FOR SELECT TO authenticated USING (user_id = auth.uid());
DROP POLICY IF EXISTS "designs_insert_own" ON public.saved_house_designs;
CREATE POLICY "designs_insert_own" ON public.saved_house_designs FOR INSERT TO authenticated
  WITH CHECK (user_id = auth.uid() AND (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid())));
DROP POLICY IF EXISTS "designs_update_own" ON public.saved_house_designs;
CREATE POLICY "designs_update_own" ON public.saved_house_designs FOR UPDATE TO authenticated
  USING (user_id = auth.uid())
  WITH CHECK (user_id = auth.uid() AND (project_id IS NULL OR EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_id AND p.user_id = auth.uid())));
DROP POLICY IF EXISTS "designs_delete_own" ON public.saved_house_designs;
CREATE POLICY "designs_delete_own" ON public.saved_house_designs FOR DELETE TO authenticated USING (user_id = auth.uid());

DROP TRIGGER IF EXISTS saved_house_designs_set_updated_at ON public.saved_house_designs;
CREATE TRIGGER saved_house_designs_set_updated_at BEFORE UPDATE ON public.saved_house_designs FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();
CREATE INDEX IF NOT EXISTS idx_saved_designs_user ON public.saved_house_designs (user_id, updated_at DESC);
CREATE INDEX IF NOT EXISTS idx_saved_designs_project ON public.saved_house_designs (project_id);

-- ---------------------------------------------------------------------------------------------------------------------
-- project_updates: append-only history (users can read their own; rows are written by the trigger below)
CREATE TABLE IF NOT EXISTS public.project_updates (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  project_id uuid NOT NULL REFERENCES public.projects(id) ON DELETE CASCADE,
  user_id uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  kind text NOT NULL CHECK (kind IN ('created', 'updated', 'status_changed', 'floor_plan_saved', 'estimate_saved', 'note')),
  message text NOT NULL DEFAULT '' CHECK (char_length(message) <= 500),
  metadata jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.project_updates ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "updates_select_own_project" ON public.project_updates;
CREATE POLICY "updates_select_own_project" ON public.project_updates FOR SELECT TO authenticated
  USING (EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_updates.project_id AND p.user_id = auth.uid()));

-- users may add their own free-text notes to their own projects; history rows cannot be edited or deleted by users
DROP POLICY IF EXISTS "updates_insert_note_own_project" ON public.project_updates;
CREATE POLICY "updates_insert_note_own_project" ON public.project_updates FOR INSERT TO authenticated
  WITH CHECK (kind = 'note' AND user_id = auth.uid()
              AND EXISTS (SELECT 1 FROM public.projects p WHERE p.id = project_updates.project_id AND p.user_id = auth.uid()));

CREATE OR REPLACE FUNCTION public.log_project_change()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF TG_OP = 'INSERT' THEN
    INSERT INTO public.project_updates (project_id, user_id, kind, message, metadata)
    VALUES (NEW.id, NEW.user_id, 'created', 'Project created', jsonb_build_object('house_type', NEW.house_type, 'floors', NEW.floors));
  ELSIF NEW.status IS DISTINCT FROM OLD.status THEN
    INSERT INTO public.project_updates (project_id, user_id, kind, message, metadata)
    VALUES (NEW.id, NEW.user_id, 'status_changed', 'Status changed from ' || OLD.status || ' to ' || NEW.status,
            jsonb_build_object('from', OLD.status, 'to', NEW.status));
  ELSIF NEW.house_type IS DISTINCT FROM OLD.house_type OR NEW.floors IS DISTINCT FROM OLD.floors
        OR NEW.plot_length_ft IS DISTINCT FROM OLD.plot_length_ft OR NEW.plot_width_ft IS DISTINCT FROM OLD.plot_width_ft THEN
    INSERT INTO public.project_updates (project_id, user_id, kind, message, metadata)
    VALUES (NEW.id, NEW.user_id, 'updated', 'Project details updated',
            jsonb_build_object('house_type', NEW.house_type, 'floors', NEW.floors, 'plot_length_ft', NEW.plot_length_ft, 'plot_width_ft', NEW.plot_width_ft));
  END IF;
  RETURN NEW;
END;
$$;
DROP TRIGGER IF EXISTS projects_log_change ON public.projects;
CREATE TRIGGER projects_log_change AFTER INSERT OR UPDATE ON public.projects FOR EACH ROW EXECUTE FUNCTION public.log_project_change();

CREATE INDEX IF NOT EXISTS idx_project_updates_project ON public.project_updates (project_id, created_at DESC);

-- ---------------------------------------------------------------------------------------------------------------------
-- contact_messages: anyone may submit (validated), only admins may read
CREATE TABLE IF NOT EXISTS public.contact_messages (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid DEFAULT auth.uid() REFERENCES auth.users(id) ON DELETE SET NULL,
  name text NOT NULL CHECK (char_length(btrim(name)) BETWEEN 1 AND 120),
  email text NOT NULL CHECK (email ~* '^[^@[:space:]]+@[^@[:space:]]+\.[^@[:space:]]+$' AND char_length(email) <= 254),
  subject text NOT NULL DEFAULT '' CHECK (char_length(subject) <= 160),
  message text NOT NULL CHECK (char_length(btrim(message)) BETWEEN 5 AND 4000),
  status text NOT NULL DEFAULT 'new' CHECK (status IN ('new', 'read', 'resolved')),
  created_at timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE public.contact_messages ENABLE ROW LEVEL SECURITY;

DROP POLICY IF EXISTS "contact_insert_public" ON public.contact_messages;
CREATE POLICY "contact_insert_public" ON public.contact_messages FOR INSERT
  TO anon, authenticated WITH CHECK (status = 'new' AND (user_id IS NULL OR user_id = auth.uid()));
DROP POLICY IF EXISTS "contact_admin_read" ON public.contact_messages;
CREATE POLICY "contact_admin_read" ON public.contact_messages FOR SELECT TO authenticated USING (public.is_admin());
DROP POLICY IF EXISTS "contact_admin_update" ON public.contact_messages;
CREATE POLICY "contact_admin_update" ON public.contact_messages FOR UPDATE TO authenticated USING (public.is_admin()) WITH CHECK (public.is_admin());
CREATE INDEX IF NOT EXISTS idx_contact_created ON public.contact_messages (created_at DESC);

-- ---------------------------------------------------------------------------------------------------------------------
-- rate limiting store (no direct access for any client role: RLS on, no policies)
CREATE TABLE IF NOT EXISTS public.api_rate_limits (
  bucket text NOT NULL,
  subject uuid NOT NULL,
  window_start timestamptz NOT NULL,
  request_count integer NOT NULL DEFAULT 0,
  PRIMARY KEY (bucket, subject, window_start)
);
ALTER TABLE public.api_rate_limits ENABLE ROW LEVEL SECURITY;

-- returns true when the request is allowed, false when the caller exceeded `p_limit` requests in the current window
CREATE OR REPLACE FUNCTION public.check_rate_limit(p_bucket text, p_limit integer, p_window_seconds integer)
RETURNS boolean
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_window timestamptz;
  v_count integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF p_limit < 1 OR p_window_seconds < 1 OR char_length(p_bucket) NOT BETWEEN 1 AND 60 THEN
    RAISE EXCEPTION 'Invalid rate limit arguments' USING ERRCODE = '22023';
  END IF;
  v_window := to_timestamp(floor(extract(epoch FROM now()) / p_window_seconds) * p_window_seconds);

  INSERT INTO public.api_rate_limits (bucket, subject, window_start, request_count)
  VALUES (p_bucket, v_uid, v_window, 1)
  ON CONFLICT (bucket, subject, window_start)
  DO UPDATE SET request_count = public.api_rate_limits.request_count + 1
  RETURNING request_count INTO v_count;

  -- housekeeping: only this caller's expired windows (never an unconditional delete)
  DELETE FROM public.api_rate_limits
  WHERE subject = v_uid AND bucket = p_bucket AND window_start < now() - make_interval(secs => p_window_seconds * 4);

  RETURN v_count <= p_limit;
END;
$$;
REVOKE ALL ON FUNCTION public.check_rate_limit(text, integer, integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.check_rate_limit(text, integer, integer) TO authenticated;
