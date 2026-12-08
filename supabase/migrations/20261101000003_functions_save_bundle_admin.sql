/*
# Transactional save, admin statistics and labour verification

## save_project_bundle(p_project, p_floor_plans, p_cost) -> uuid
Saves a project, ALL of its floor plans and (optionally) its cost estimate in ONE database transaction: either everything is
stored or nothing is. It is SECURITY INVOKER, so Row Level Security applies exactly as for direct table access: a caller can only
create or update projects that belong to them. The floor plans of the project are replaced inside the same transaction (the DELETE is
scoped to this project only), so a failed save can never leave a half-written project.

## admin_platform_stats() -> jsonb       (admins only)
## admin_set_labour_verification(...)    (admins only; SAMPLE/demo records can never be verified)

No existing data is modified by this migration.
*/

-- history entries are written through this helper (RLS only lets users insert free-text notes directly).
-- It verifies that the caller owns the project, so it cannot be used to write into someone else's history.
CREATE OR REPLACE FUNCTION public.add_project_update(p_project_id uuid, p_kind text, p_message text, p_metadata jsonb DEFAULT '{}'::jsonb)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF auth.uid() IS NULL THEN
    RAISE EXCEPTION 'Authentication required' USING ERRCODE = '28000';
  END IF;
  IF NOT EXISTS (SELECT 1 FROM public.projects p WHERE p.id = p_project_id AND p.user_id = auth.uid()) THEN
    RAISE EXCEPTION 'Project not found or not owned by you' USING ERRCODE = '42501';
  END IF;
  INSERT INTO public.project_updates (project_id, user_id, kind, message, metadata)
  VALUES (p_project_id, auth.uid(), p_kind, left(coalesce(p_message, ''), 500), coalesce(p_metadata, '{}'::jsonb));
END;
$$;
REVOKE ALL ON FUNCTION public.add_project_update(uuid, text, text, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.add_project_update(uuid, text, text, jsonb) TO authenticated;

CREATE OR REPLACE FUNCTION public.save_project_bundle(p_project jsonb, p_floor_plans jsonb, p_cost jsonb DEFAULT NULL)
RETURNS uuid
LANGUAGE plpgsql
SECURITY INVOKER
SET search_path = public
AS $$
DECLARE
  v_uid uuid := auth.uid();
  v_id uuid;
  v_floors integer;
  v_status text;
  v_name text;
  v_n integer;
BEGIN
  IF v_uid IS NULL THEN
    RAISE EXCEPTION 'You must be signed in to save a project' USING ERRCODE = '28000';
  END IF;
  IF p_project IS NULL OR jsonb_typeof(p_project) <> 'object' THEN
    RAISE EXCEPTION 'Invalid project data' USING ERRCODE = '22023';
  END IF;
  IF p_floor_plans IS NULL OR jsonb_typeof(p_floor_plans) <> 'array' OR jsonb_array_length(p_floor_plans) NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'A project needs between 1 and 5 floor plans' USING ERRCODE = '22023';
  END IF;

  v_floors := (p_project ->> 'floors')::integer;
  v_status := coalesce(nullif(p_project ->> 'status', ''), 'planning');
  v_name := left(coalesce(nullif(btrim(p_project ->> 'name'), ''), 'Untitled Project'), 120);
  IF v_floors IS NULL OR v_floors NOT BETWEEN 1 AND 5 THEN
    RAISE EXCEPTION 'Floors must be between 1 and 5' USING ERRCODE = '22023';
  END IF;
  IF v_status NOT IN ('planning', 'estimated', 'in_progress', 'completed', 'archived') THEN
    RAISE EXCEPTION 'Unknown project status' USING ERRCODE = '22023';
  END IF;
  IF jsonb_array_length(p_floor_plans) <> v_floors THEN
    RAISE EXCEPTION 'The number of floor plans (%) does not match the number of floors (%)', jsonb_array_length(p_floor_plans), v_floors USING ERRCODE = '22023';
  END IF;

  v_id := nullif(p_project ->> 'id', '')::uuid;

  INSERT INTO public.projects AS pr (
    id, user_id, name, plot_length_ft, plot_width_ft, plot_area_sqft, buildable_area_sqft, floors, house_type,
    builtup_area_sqft, requirements, vastu_enabled, style_preferences, status
  ) VALUES (
    coalesce(v_id, gen_random_uuid()), v_uid, v_name,
    coalesce((p_project ->> 'plot_length_ft')::numeric, 0), coalesce((p_project ->> 'plot_width_ft')::numeric, 0),
    coalesce((p_project ->> 'plot_area_sqft')::numeric, 0), coalesce((p_project ->> 'buildable_area_sqft')::numeric, 0),
    v_floors, coalesce(nullif(p_project ->> 'house_type', ''), '2 BHK'),
    coalesce((p_project ->> 'builtup_area_sqft')::numeric, 0),
    coalesce(p_project -> 'requirements', '{}'::jsonb), coalesce((p_project ->> 'vastu_enabled')::boolean, false),
    coalesce(p_project -> 'style_preferences', '{}'::jsonb), v_status
  )
  ON CONFLICT (id) DO UPDATE SET
    name = EXCLUDED.name, plot_length_ft = EXCLUDED.plot_length_ft, plot_width_ft = EXCLUDED.plot_width_ft,
    plot_area_sqft = EXCLUDED.plot_area_sqft, buildable_area_sqft = EXCLUDED.buildable_area_sqft, floors = EXCLUDED.floors,
    house_type = EXCLUDED.house_type, builtup_area_sqft = EXCLUDED.builtup_area_sqft, requirements = EXCLUDED.requirements,
    vastu_enabled = EXCLUDED.vastu_enabled, style_preferences = EXCLUDED.style_preferences, status = EXCLUDED.status
  WHERE pr.user_id = v_uid
  RETURNING pr.id INTO v_id;

  IF v_id IS NULL THEN
    RAISE EXCEPTION 'Project not found or not owned by you' USING ERRCODE = '42501';
  END IF;

  -- floor plans of THIS project, replaced atomically with the rest of the save
  DELETE FROM public.floor_plans WHERE project_id = v_id;
  INSERT INTO public.floor_plans (project_id, floor_number, layout_data)
  SELECT v_id, (t.ord - 1)::integer, t.elem
  FROM jsonb_array_elements(p_floor_plans) WITH ORDINALITY AS t(elem, ord);
  GET DIAGNOSTICS v_n = ROW_COUNT;
  IF v_n <> v_floors THEN
    RAISE EXCEPTION 'Could not store all floor plans' USING ERRCODE = 'XX000';
  END IF;

  IF p_cost IS NOT NULL AND jsonb_typeof(p_cost) = 'object' THEN
    UPDATE public.cost_estimates SET
      material_cost = coalesce((p_cost ->> 'material_cost')::numeric, 0),
      labour_cost = coalesce((p_cost ->> 'labour_cost')::numeric, 0),
      other_cost = coalesce((p_cost ->> 'other_cost')::numeric, 0),
      total_cost = coalesce((p_cost ->> 'total_cost')::numeric, 0),
      material_breakdown = coalesce(p_cost -> 'material_breakdown', '[]'::jsonb),
      labour_breakdown = coalesce(p_cost -> 'labour_breakdown', '[]'::jsonb),
      model_source = nullif(p_cost ->> 'model_source', ''),
      model_version = nullif(p_cost ->> 'model_version', ''),
      prediction_metadata = coalesce(p_cost -> 'prediction_metadata', '{}'::jsonb)
    WHERE project_id = v_id;
    IF NOT FOUND THEN
      INSERT INTO public.cost_estimates (project_id, material_cost, labour_cost, other_cost, total_cost, material_breakdown, labour_breakdown,
                                         model_source, model_version, prediction_metadata)
      VALUES (v_id,
        coalesce((p_cost ->> 'material_cost')::numeric, 0), coalesce((p_cost ->> 'labour_cost')::numeric, 0),
        coalesce((p_cost ->> 'other_cost')::numeric, 0), coalesce((p_cost ->> 'total_cost')::numeric, 0),
        coalesce(p_cost -> 'material_breakdown', '[]'::jsonb), coalesce(p_cost -> 'labour_breakdown', '[]'::jsonb),
        nullif(p_cost ->> 'model_source', ''), nullif(p_cost ->> 'model_version', ''), coalesce(p_cost -> 'prediction_metadata', '{}'::jsonb));
    END IF;
    PERFORM public.add_project_update(v_id, 'estimate_saved', 'Cost estimate saved');
  END IF;

  PERFORM public.add_project_update(v_id, 'floor_plan_saved', 'Floor plans saved', jsonb_build_object('floors', v_floors));

  RETURN v_id;
END;
$$;
REVOKE ALL ON FUNCTION public.save_project_bundle(jsonb, jsonb, jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.save_project_bundle(jsonb, jsonb, jsonb) TO authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_platform_stats()
RETURNS jsonb
LANGUAGE plpgsql
STABLE
SECURITY DEFINER
SET search_path = public
AS $$
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  RETURN jsonb_build_object(
    'users', (SELECT count(*) FROM public.profiles),
    'admins', (SELECT count(*) FROM public.profiles WHERE role = 'admin'),
    'projects_total', (SELECT count(*) FROM public.projects),
    'projects_last_30_days', (SELECT count(*) FROM public.projects WHERE created_at > now() - interval '30 days'),
    'projects_by_status', (SELECT coalesce(jsonb_object_agg(s.status, s.c), '{}'::jsonb) FROM (SELECT status, count(*) AS c FROM public.projects GROUP BY status) s),
    'estimates_total', (SELECT count(*) FROM public.cost_estimates),
    'materials_active', (SELECT count(*) FROM public.materials WHERE is_active),
    'materials_market_verified', (SELECT count(*) FROM public.materials WHERE is_active AND is_market_verified),
    'labour_by_status', (SELECT coalesce(jsonb_object_agg(s.verification_status, s.c), '{}'::jsonb) FROM (SELECT verification_status, count(*) AS c FROM public.labour GROUP BY verification_status) s),
    'contact_messages_new', (SELECT count(*) FROM public.contact_messages WHERE status = 'new'),
    'generated_at', now()
  );
END;
$$;
REVOKE ALL ON FUNCTION public.admin_platform_stats() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_platform_stats() TO authenticated;

-- ---------------------------------------------------------------------------------------------------------------------
CREATE OR REPLACE FUNCTION public.admin_set_labour_verification(p_id uuid, p_status text, p_notes text DEFAULT NULL)
RETURNS void
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = public
AS $$
DECLARE
  v_demo boolean;
BEGIN
  IF NOT public.is_admin() THEN
    RAISE EXCEPTION 'Administrator access required' USING ERRCODE = '42501';
  END IF;
  IF p_status NOT IN ('pending', 'verified', 'rejected') THEN
    RAISE EXCEPTION 'Status must be pending, verified or rejected' USING ERRCODE = '22023';
  END IF;
  SELECT is_demo INTO v_demo FROM public.labour WHERE id = p_id;
  IF NOT FOUND THEN
    RAISE EXCEPTION 'Labour record not found' USING ERRCODE = 'P0002';
  END IF;
  IF v_demo AND p_status = 'verified' THEN
    RAISE EXCEPTION 'Sample/demo records can never be marked verified. Add the real worker as a new record and verify that one.' USING ERRCODE = '22023';
  END IF;
  UPDATE public.labour SET
    verification_status = p_status,
    verified_at = CASE WHEN p_status = 'verified' THEN now() ELSE NULL END,
    verified_by = CASE WHEN p_status = 'verified' THEN auth.uid() ELSE NULL END,
    verification_notes = left(p_notes, 500)
  WHERE id = p_id;
END;
$$;
REVOKE ALL ON FUNCTION public.admin_set_labour_verification(uuid, text, text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.admin_set_labour_verification(uuid, text, text) TO authenticated;
