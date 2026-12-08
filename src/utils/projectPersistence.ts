import type { SupabaseClient } from '@supabase/supabase-js';
import type { Project, FloorPlanData, FloorPlan } from '@/types';
import { describeDbError, isFunctionMissing } from '@/lib/errors';

export interface CostPayload {
  material_cost: number; labour_cost: number; other_cost: number; total_cost: number;
  material_breakdown: unknown; labour_breakdown: unknown;
  /** where the numbers came from, e.g. 'ml-random-forest' | 'temporary-heuristic' | 'plan-takeoff' (optional) */
  model_source?: string; model_version?: string; prediction_metadata?: Record<string, unknown>;
}

export interface SaveInput {
  userId: string;
  project: Project;
  floorPlans: FloorPlanData[];
  status: 'planning' | 'estimated';
  cost?: CostPayload;
}

const fail = (what: string, err: { message?: string } | null) => new Error(`${what}${err?.message ? `: ${err.message}` : ''}`);

/**
 * Saves the project row, its floor plans and (optionally) the cost estimate.
 * Every Supabase result is checked: any failure throws, so callers never show a false "saved".
 * New floor-plan rows are inserted BEFORE the old ones are removed, so a failed save cannot
 * destroy the previously saved plan.
 */
export async function saveProjectBundle(sb: SupabaseClient, input: SaveInput): Promise<{ projectId: string }> {
  const { project, floorPlans, status, cost, userId } = input;
  if (!floorPlans.length) throw new Error('Generate a floor plan before saving the project.');
  if (floorPlans.some(p => p.version !== 2)) throw new Error('The floor plan is out of date. Regenerate it before saving.');

  // Preferred path: ONE database transaction (supabase/migrations/..._functions_save_bundle_admin.sql).
  if (typeof (sb as { rpc?: unknown }).rpc === 'function') {
    const row = {
      ...(project.id ? { id: project.id } : {}),
      name: project.name || 'Untitled Project', plot_length_ft: project.plot_length_ft, plot_width_ft: project.plot_width_ft,
      plot_area_sqft: project.plot_area_sqft, buildable_area_sqft: project.buildable_area_sqft, floors: project.floors,
      house_type: project.house_type, builtup_area_sqft: project.builtup_area_sqft, requirements: project.requirements,
      vastu_enabled: project.vastu_enabled, style_preferences: project.style_preferences, status,
    };
    const { data, error } = await sb.rpc('save_project_bundle', { p_project: row, p_floor_plans: floorPlans, p_cost: cost ?? null });
    if (!error && typeof data === 'string' && data) return { projectId: data };
    if (error && !isFunctionMissing(error)) throw new Error(describeDbError(error, 'save the project'));
    if (!error) throw new Error('The server did not confirm the save. Please try again.');
    // function missing (migration not applied yet): fall through to the step-by-step path below
  }
  return saveProjectBundleStepwise(sb, { userId, project, floorPlans, status, cost });
}

/** Legacy step-by-step save, used ONLY when the transactional database function is not installed. */
async function saveProjectBundleStepwise(sb: SupabaseClient, input: SaveInput): Promise<{ projectId: string }> {
  const { userId, project, floorPlans, status, cost } = input;
  const row = {
    ...(project.id ? { id: project.id } : {}),
    name: project.name || 'Untitled Project',
    user_id: userId,
    plot_length_ft: project.plot_length_ft,
    plot_width_ft: project.plot_width_ft,
    plot_area_sqft: project.plot_area_sqft,
    buildable_area_sqft: project.buildable_area_sqft,
    floors: project.floors,
    house_type: project.house_type,
    builtup_area_sqft: project.builtup_area_sqft,
    requirements: project.requirements,
    vastu_enabled: project.vastu_enabled,
    style_preferences: project.style_preferences,
    status,
    updated_at: new Date().toISOString(),
  };
  const { data: proj, error: pErr } = await sb.from('projects').upsert(row).select().single();
  if (pErr || !proj) throw fail('Could not save the project', pErr);
  const projectId = proj.id as string;

  // floor plans: insert new first, then remove the old rows
  const { data: oldRows, error: oErr } = await sb.from('floor_plans').select('id').eq('project_id', projectId);
  if (oErr) throw fail('Could not read the existing floor plans', oErr);
  const { data: inserted, error: iErr } = await sb.from('floor_plans')
    .insert(floorPlans.map((layout_data, floor_number) => ({ project_id: projectId, floor_number, layout_data })))
    .select('id');
  if (iErr) throw fail('Could not save the floor plans', iErr);
  if (!inserted || inserted.length !== floorPlans.length) throw new Error('Could not save all floor plans.');
  const oldIds = (oldRows ?? []).map((r: { id: string }) => r.id);
  if (oldIds.length) {
    const { error: dErr } = await sb.from('floor_plans').delete().in('id', oldIds);
    if (dErr) throw fail('Saved the new floor plans but could not remove the previous version', dErr);
  }

  if (cost) {
    const { data: ex, error: eErr } = await sb.from('cost_estimates').select('id').eq('project_id', projectId).limit(1);
    if (eErr) throw fail('Could not read the cost estimate', eErr);
    // the step-by-step path only runs when migrations are missing, so drop the columns those migrations add
    const { model_source: _s, model_version: _v, prediction_metadata: _m, ...legacyCost } = cost;
    const payload = { project_id: projectId, ...legacyCost };
    const q = ex && ex.length ? sb.from('cost_estimates').update(payload).eq('id', ex[0].id) : sb.from('cost_estimates').insert(payload);
    const { error: cErr } = await q;
    if (cErr) throw fail('Could not save the cost estimate', cErr);
  }
  return { projectId };
}

/** Loads the saved floor plans of a project (ordered by floor) so a reopened project can restore them. */
export async function fetchFloorPlans(sb: SupabaseClient, projectId: string): Promise<FloorPlan[]> {
  const { data, error } = await sb.from('floor_plans').select('*').eq('project_id', projectId).order('floor_number', { ascending: true });
  if (error) throw fail('Could not load the saved floor plans', error);
  return (data ?? []) as FloorPlan[];
}
