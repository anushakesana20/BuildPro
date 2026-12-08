/*
# Worker self-registration and administrator approval

Purely additive and re-runnable. No DROP TABLE / TRUNCATE / DELETE / UPDATE of existing rows. `labour`, `labour_public`, the 30 demonstration
profiles, `worker_accounts`, `conversations`, `messages` and every existing policy/function are NOT modified; this file only reuses them.

## New objects
* `worker_applications` one row per application. A person applies while signed in; the account is `auth.uid()` (never a value from the browser) and the
                        e-mail is copied from `auth.users`. status: pending -> approved | rejected. A person can hold only ONE pending-or-approved
                        application at a time (partial unique index); after a rejection they may apply again (a new row, history is kept).
* `submit_worker_application(...)`          the only way to create an application (direct INSERT is revoked).
* `admin_approve_worker_application(id, notes)`  ADMIN ONLY. In ONE transaction: creates the real (non-demo) labour profile as verified, links it to the
                        applicant's own account in `worker_accounts` (the existing guard trigger still runs) and marks the application approved.
                        If any step fails everything is rolled back: no half-approved worker can exist.
* `admin_reject_worker_application(id, reason)`  ADMIN ONLY; a reason is required.

## Security
* RLS on; SELECT policy: the applicant sees only their own rows, administrators see all. INSERT/UPDATE/DELETE are revoked from `anon` and `authenticated`.
* Role, status, reviewer and user id are never accepted from the client. Only `is_admin()` (reads `profiles.role`, which a user cannot change) can approve/reject.
* An administrator account cannot apply as a worker; an account that is already linked to a worker profile cannot apply again.
* Approval refuses to create a second real profile for the same phone number (duplicate protection) and refuses an applicant who is already linked.
* Private contact details only ever become public through the existing `labour_public` view, which shows `contact` for verified non-demo rows only.
*/

CREATE TABLE IF NOT EXISTS public.worker_applications (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  user_id uuid NOT NULL REFERENCES auth.users(id) ON DELETE CASCADE,
  full_name text NOT NULL,
  email text NOT NULL,
  phone text NOT NULL,
  city text NOT NULL,
  trade text NOT NULL,
  experience_years int NOT NULL,
  availability text NOT NULL DEFAULT 'Available',
  description text NOT NULL DEFAULT '',
  status text NOT NULL DEFAULT 'pending',
  rejection_reason text,
  labour_id uuid REFERENCES public.labour(id) ON DELETE SET NULL,
  reviewed_by uuid REFERENCES auth.users(id) ON DELETE SET NULL,
  reviewed_at timestamptz,
  review_notes text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  CONSTRAINT worker_applications_status_known CHECK (status IN ('pending', 'approved', 'rejected')),
  CONSTRAINT worker_applications_experience_range CHECK (experience_years BETWEEN 0 AND 70),
  CONSTRAINT worker_applications_availability_known CHECK (availability IN ('Available', 'Busy', 'Unavailable')),
  CONSTRAINT worker_applications_phone_format CHECK (phone ~ '^\+?[0-9]{10,15}$'),
  CONSTRAINT worker_applications_text_lengths CHECK (char_length(full_name) BETWEEN 2 AND 120 AND char_length(city) BETWEEN 2 AND 80
    AND char_length(trade) BETWEEN 2 AND 60 AND char_length(description) <= 1000),
  CONSTRAINT worker_applications_reject_needs_reason CHECK (status <> 'rejected' OR char_length(btrim(coalesce(rejection_reason, ''))) >= 5)
);
-- one pending-or-approved application per person (a rejected one may be followed by a new application)
CREATE UNIQUE INDEX IF NOT EXISTS worker_applications_one_active_per_user ON public.worker_applications (user_id) WHERE status IN ('pending', 'approved');
CREATE INDEX IF NOT EXISTS worker_applications_status_idx ON public.worker_applications (status, created_at DESC);
CREATE INDEX IF NOT EXISTS worker_applications_user_idx ON public.worker_applications (user_id, created_at DESC);

ALTER TABLE public.worker_applications ENABLE ROW LEVEL SECURITY;
DROP POLICY IF EXISTS "worker_applications_read" ON public.worker_applications;
CREATE POLICY "worker_applications_read" ON public.worker_applications FOR SELECT TO authenticated
  USING (user_id = auth.uid() OR public.is_admin());

REVOKE ALL ON public.worker_applications FROM anon;
REVOKE INSERT, UPDATE, DELETE, TRUNCATE ON public.worker_applications FROM authenticated;
GRANT SELECT ON public.worker_applications TO authenticated;

DROP TRIGGER IF EXISTS worker_applications_set_updated_at ON public.worker_applications;
CREATE TRIGGER worker_applications_set_updated_at BEFORE UPDATE ON public.worker_applications FOR EACH ROW EXECUTE FUNCTION public.set_updated_at();

-- ===== submit =====
CREATE OR REPLACE FUNCTION public.submit_worker_application(
  p_full_name text, p_phone text, p_city text, p_trade text, p_experience_years int, p_availability text, p_description text)
RETURNS public.worker_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_email text;
  v_name text := btrim(coalesce(p_full_name, ''));
  v_phone text := regexp_replace(coalesce(p_phone, ''), '[\s\-\(\)]', '', 'g');
  v_city text := btrim(coalesce(p_city, ''));
  v_trade text := btrim(coalesce(p_trade, ''));
  v_desc text := btrim(coalesce(p_description, ''));
  v_av text := coalesce(nullif(btrim(coalesce(p_availability, '')), ''), 'Available');
  v_row public.worker_applications;
BEGIN
  IF v_uid IS NULL THEN RAISE EXCEPTION 'Please sign in first' USING ERRCODE = '28000'; END IF;
  IF public.is_admin() THEN RAISE EXCEPTION 'Administrator accounts cannot register as workers' USING ERRCODE = '42501'; END IF;
  IF char_length(v_name) NOT BETWEEN 2 AND 120 THEN RAISE EXCEPTION 'Enter your full name (2-120 characters)' USING ERRCODE = '22023'; END IF;
  IF v_phone !~ '^\+?[0-9]{10,15}$' THEN RAISE EXCEPTION 'Enter a valid phone number (10-15 digits)' USING ERRCODE = '22023'; END IF;
  IF char_length(v_city) NOT BETWEEN 2 AND 80 THEN RAISE EXCEPTION 'Enter your city or location' USING ERRCODE = '22023'; END IF;
  IF char_length(v_trade) NOT BETWEEN 2 AND 60 THEN RAISE EXCEPTION 'Choose your trade' USING ERRCODE = '22023'; END IF;
  IF p_experience_years IS NULL OR p_experience_years NOT BETWEEN 0 AND 70 THEN RAISE EXCEPTION 'Years of experience must be between 0 and 70' USING ERRCODE = '22023'; END IF;
  IF v_av NOT IN ('Available', 'Busy', 'Unavailable') THEN RAISE EXCEPTION 'Availability must be Available, Busy or Unavailable' USING ERRCODE = '22023'; END IF;
  IF char_length(v_desc) < 10 OR char_length(v_desc) > 1000 THEN RAISE EXCEPTION 'Describe your skills in 10-1000 characters' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.worker_accounts WHERE user_id = v_uid) THEN
    RAISE EXCEPTION 'This account is already registered as a worker' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.worker_applications WHERE user_id = v_uid AND status = 'pending') THEN
    RAISE EXCEPTION 'You already have an application awaiting approval' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (SELECT 1 FROM public.worker_applications WHERE user_id = v_uid AND status = 'approved') THEN
    RAISE EXCEPTION 'Your application was already approved' USING ERRCODE = '23505';
  END IF;
  SELECT email INTO v_email FROM auth.users WHERE id = v_uid;
  IF v_email IS NULL THEN RAISE EXCEPTION 'Your account has no e-mail address' USING ERRCODE = '22023'; END IF;
  INSERT INTO public.worker_applications (user_id, full_name, email, phone, city, trade, experience_years, availability, description)
  VALUES (v_uid, v_name, lower(v_email), v_phone, v_city, v_trade, p_experience_years, v_av, v_desc)
  RETURNING * INTO v_row;
  RETURN v_row;
END
$$;

-- ===== approve (atomic: profile + link + status in one transaction) =====
CREATE OR REPLACE FUNCTION public.admin_approve_worker_application(p_application_id uuid, p_notes text DEFAULT NULL)
RETURNS public.worker_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE
  a public.worker_applications;
  v_labour uuid;
  v_notes text := btrim(coalesce(p_notes, ''));
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501'; END IF;
  SELECT * INTO a FROM public.worker_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002'; END IF;
  IF a.status <> 'pending' THEN RAISE EXCEPTION 'This application is already %', a.status USING ERRCODE = '22023'; END IF;
  IF char_length(v_notes) < 3 THEN RAISE EXCEPTION 'Add a short note describing how the worker was verified' USING ERRCODE = '22023'; END IF;
  IF EXISTS (SELECT 1 FROM public.worker_accounts WHERE user_id = a.user_id) THEN
    RAISE EXCEPTION 'This account is already linked to a worker profile' USING ERRCODE = '23505';
  END IF;
  IF EXISTS (
    SELECT 1 FROM public.labour l
    WHERE NOT l.is_demo AND l.verification_status IN ('pending', 'verified')
      AND right(regexp_replace(l.contact, '[^0-9]', '', 'g'), 10) = right(a.phone, 10)
  ) THEN
    RAISE EXCEPTION 'A real labour profile with this phone number already exists. Review it under Labour records before approving a second one' USING ERRCODE = '23505';
  END IF;

  INSERT INTO public.labour (name, category, trade, location, experience, rating, contact, is_demo, completed_jobs, availability, description,
                             verification_status, verified_at, verified_by, verification_notes)
  VALUES (a.full_name, a.trade, a.trade, a.city, a.experience_years, 0, a.phone, false, 0, a.availability, a.description,
          'verified', now(), auth.uid(), left(v_notes, 500))
  RETURNING id INTO v_labour;

  -- the existing worker_accounts_guard trigger runs here too: only a genuine, verified, non-demo profile can be linked
  INSERT INTO public.worker_accounts (labour_id, user_id, linked_by) VALUES (v_labour, a.user_id, auth.uid());

  UPDATE public.worker_applications
     SET status = 'approved', labour_id = v_labour, reviewed_by = auth.uid(), reviewed_at = now(), review_notes = left(v_notes, 500), rejection_reason = NULL
   WHERE id = a.id
   RETURNING * INTO a;
  RETURN a;
END
$$;

-- ===== reject =====
CREATE OR REPLACE FUNCTION public.admin_reject_worker_application(p_application_id uuid, p_reason text)
RETURNS public.worker_applications LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
DECLARE a public.worker_applications; v_reason text := btrim(coalesce(p_reason, ''));
BEGIN
  IF NOT public.is_admin() THEN RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501'; END IF;
  IF char_length(v_reason) < 5 OR char_length(v_reason) > 500 THEN RAISE EXCEPTION 'Give a reason of 5-500 characters' USING ERRCODE = '22023'; END IF;
  SELECT * INTO a FROM public.worker_applications WHERE id = p_application_id FOR UPDATE;
  IF NOT FOUND THEN RAISE EXCEPTION 'Application not found' USING ERRCODE = 'P0002'; END IF;
  IF a.status <> 'pending' THEN RAISE EXCEPTION 'This application is already %', a.status USING ERRCODE = '22023'; END IF;
  UPDATE public.worker_applications
     SET status = 'rejected', rejection_reason = v_reason, reviewed_by = auth.uid(), reviewed_at = now()
   WHERE id = a.id
   RETURNING * INTO a;
  RETURN a;
END
$$;

-- ===== execute permissions: signed-in users only; anon can call nothing =====
REVOKE ALL ON FUNCTION public.submit_worker_application(text, text, text, text, int, text, text),
  public.admin_approve_worker_application(uuid, text), public.admin_reject_worker_application(uuid, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.submit_worker_application(text, text, text, text, int, text, text),
  public.admin_approve_worker_application(uuid, text), public.admin_reject_worker_application(uuid, text) TO authenticated;
