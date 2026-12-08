import { describe, it, expect } from 'vitest';
import { createFakeSupabase, newFakeDb } from './fakeSupabase';
import { saveProjectBundle } from '../utils/projectPersistence';
import { describeDbError, describeAuthError, validatePassword, validateEmail, safeRedirectPath, isFunctionMissing } from '../lib/errors';
import type { Project, FloorPlanData } from '../types';
import { generateBuildingPlans } from '../utils/floorplan/generate';
import { plot, req } from '../utils/floorplan/__tests__/helpers';

const plans = (floors = 1): FloorPlanData[] => generateBuildingPlans({ plot: plot(40, 60, floors), requirements: req(['living', 'kitchen'], 2, 1), houseType: 'Modern House', totalFloors: floors }).plans!;
const project = (floors = 1, id?: string): Project => ({
  ...(id ? { id } : {}), name: 'Test house', plot_length_ft: 40, plot_width_ft: 60, plot_area_sqft: 2400, buildable_area_sqft: 1768, floors,
  house_type: 'Modern House', builtup_area_sqft: 1200, requirements: {} as never, vastu_enabled: false, style_preferences: {} as never, status: 'planning',
});
const cost = { material_cost: 1, labour_cost: 2, other_cost: 3, total_cost: 6, material_breakdown: [], labour_breakdown: [], model_source: 'temporary-heuristic', model_version: 'heuristic-v1', prediction_metadata: {} };

describe('save: transactional database function (rpc) path', () => {
  it('saves project + floor plans + estimate in one call and returns the project id', async () => {
    const f = createFakeSupabase('u1'); f.db.rpcEnabled = true;
    const { projectId } = await saveProjectBundle(f.client as never, { userId: 'u1', project: project(2), floorPlans: plans(2), status: 'estimated', cost });
    expect(f.db.tables.projects.length).toBe(1);
    expect(f.db.tables.floor_plans.map(r => r.floor_number)).toEqual([0, 1]);
    expect(f.db.tables.cost_estimates.length).toBe(1);
    expect(f.db.calls.filter(c => c.startsWith('rpc.save_project_bundle')).length).toBe(1);
    expect(f.db.calls.some(c => c === 'floor_plans.insert')).toBe(false);   // no step-by-step calls
    expect(projectId).toBe(f.db.tables.projects[0].id);
  }, 60000);
  it('re-saving updates the SAME project and replaces its floor plans (no duplicates)', async () => {
    const f = createFakeSupabase('u1'); f.db.rpcEnabled = true;
    const a = await saveProjectBundle(f.client as never, { userId: 'u1', project: project(), floorPlans: plans(), status: 'planning' });
    const b = await saveProjectBundle(f.client as never, { userId: 'u1', project: project(1, a.projectId), floorPlans: plans(), status: 'estimated', cost });
    expect(b.projectId).toBe(a.projectId);
    expect(f.db.tables.projects.length).toBe(1); expect(f.db.tables.floor_plans.length).toBe(1); expect(f.db.tables.cost_estimates.length).toBe(1);
  }, 60000);
  it('a failed save throws, shows no success, and leaves the previously saved data untouched (atomic)', async () => {
    const f = createFakeSupabase('u1'); f.db.rpcEnabled = true;
    const a = await saveProjectBundle(f.client as never, { userId: 'u1', project: project(), floorPlans: plans(), status: 'planning' });
    const before = JSON.stringify(f.db.tables);
    f.db.failures.add('rpc.save_project_bundle');
    await expect(saveProjectBundle(f.client as never, { userId: 'u1', project: project(1, a.projectId), floorPlans: plans(), status: 'estimated', cost })).rejects.toBeDefined();
    expect(JSON.stringify(f.db.tables)).toBe(before);
  }, 60000);
  it("another user cannot overwrite someone else's project by guessing its id", async () => {
    const shared = newFakeDb(); shared.rpcEnabled = true;
    const owner = createFakeSupabase('owner', shared); const attacker = createFakeSupabase('attacker', shared);
    const a = await saveProjectBundle(owner.client as never, { userId: 'owner', project: project(), floorPlans: plans(), status: 'planning' });
    const before = JSON.stringify(shared.tables);
    await expect(saveProjectBundle(attacker.client as never, { userId: 'attacker', project: project(1, a.projectId), floorPlans: plans(), status: 'planning' })).rejects.toThrow(/permission/i);
    expect(JSON.stringify(shared.tables)).toBe(before);
  }, 60000);
  it('refuses to save when floors and plan count disagree, or the plan is out of date', async () => {
    const f = createFakeSupabase('u1'); f.db.rpcEnabled = true;
    await expect(saveProjectBundle(f.client as never, { userId: 'u1', project: project(2), floorPlans: plans(1), status: 'planning' })).rejects.toBeDefined();
    await expect(saveProjectBundle(f.client as never, { userId: 'u1', project: project(), floorPlans: [], status: 'planning' })).rejects.toThrow(/Generate a floor plan/);
    await expect(saveProjectBundle(f.client as never, { userId: 'u1', project: project(), floorPlans: plans().map(p => ({ ...p, version: 1 as never })), status: 'planning' })).rejects.toThrow(/out of date/);
    expect(f.db.tables.projects.length).toBe(0);
  }, 60000);
});

describe('save: falls back ONLY when the database function is not installed', () => {
  it('uses the step-by-step path, and drops the columns that need the new migrations', async () => {
    const f = createFakeSupabase('u1');   // rpcEnabled=false -> PGRST202
    await saveProjectBundle(f.client as never, { userId: 'u1', project: project(), floorPlans: plans(), status: 'estimated', cost });
    expect(f.db.calls).toContain('rpc.save_project_bundle'); expect(f.db.calls).toContain('floor_plans.insert');
    expect(f.db.tables.cost_estimates[0]).not.toHaveProperty('model_source');
  }, 60000);
  it('a real database error is NOT retried through the fallback', async () => {
    const f = createFakeSupabase('u1'); f.db.rpcEnabled = true; f.db.failures.add('rpc.save_project_bundle');
    await expect(saveProjectBundle(f.client as never, { userId: 'u1', project: project(), floorPlans: plans(), status: 'planning' })).rejects.toBeDefined();
    expect(f.db.calls).not.toContain('floor_plans.insert');
  }, 60000);
});

describe('friendly, non-leaking error messages', () => {
  it('maps database errors to actionable text and never echoes SQL', () => {
    expect(describeDbError({ code: '42501', message: 'new row violates row-level security policy for table "projects"' })).toBe('You do not have permission to do that.');
    expect(describeDbError({ code: '23514', message: 'new row for relation "projects" violates check constraint "projects_floors_range"' })).not.toMatch(/projects_floors_range|relation/);
    expect(describeDbError({ code: 'PGRST202', message: 'Could not find the function public.x' })).toMatch(/migrations/);
    expect(describeDbError({ message: 'TypeError: Failed to fetch' })).toMatch(/internet connection/);
    expect(describeDbError({ code: '28000', message: 'JWT expired' })).toMatch(/sign in again/);
    expect(describeDbError({ message: 'select * from secret_table failed' }, 'save the project')).toBe('Could not save the project. Please try again.');
    expect(isFunctionMissing({ code: 'PGRST202' })).toBe(true); expect(isFunctionMissing({ code: '42501' })).toBe(false);
  });
  it('maps auth errors', () => {
    expect(describeAuthError('Invalid login credentials')).toMatch(/Incorrect email or password/);
    expect(describeAuthError('Email not confirmed')).toMatch(/confirm your email/);
    expect(describeAuthError('User already registered')).toMatch(/already exists/);
    expect(describeAuthError('Password should be at least 6 characters')).toMatch(/too weak/);
    expect(describeAuthError('email rate limit exceeded')).toMatch(/Too many/);
  });
  it('validates passwords and emails', () => {
    expect(validatePassword('short1')).toMatch(/at least 8/); expect(validatePassword('longpassword')).toMatch(/letter and one number/);
    expect(validatePassword('good-pass-123')).toBeNull(); expect(validatePassword('a1'.repeat(40))).toMatch(/at most 72/);
    expect(validateEmail('')).toMatch(/required/); expect(validateEmail('nope')).toMatch(/valid/); expect(validateEmail('a@b.co')).toBeNull();
  });
  it('only allows in-app redirects after login (no open redirect)', () => {
    expect(safeRedirectPath('/projects')).toBe('/projects'); expect(safeRedirectPath('/plan/cost?x=1')).toBe('/plan/cost?x=1');
    for (const bad of ['https://evil.com', '//evil.com', '/\\evil.com', 'javascript:alert(1)', '/login', '/signup', undefined, 5, '/ok\nx']) expect(safeRedirectPath(bad), String(bad)).toBe('/dashboard');
  });
});
