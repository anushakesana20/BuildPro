import { describe, it, expect } from 'vitest';
import { createFakeSupabase, toRow } from './fakeSupabase';
import { fetchMaterials, saveMaterial, deleteMaterial, fetchLabourPublic, saveLabour, setLabourVerification, fetchPlatformStats, addProjectNote, submitContactMessage, fetchProfile, saveProfile } from '../lib/db';
import { validateMaterial, validateLabour, validateContact, filterLabour, sortLabour, NO_LABOUR_FILTERS } from '../utils/validators';
import { calculateMaterials, ratesFromMaterials } from '../utils/costEngine';
import { calculatePlanQuantities } from '../utils/floorplan/quantities';
import { generateBuildingPlans } from '../utils/floorplan/generate';
import { plot, req } from '../utils/floorplan/__tests__/helpers';
import type { LabourPublic, MaterialRate } from '../types';

const mat = (o: Partial<MaterialRate> = {}): MaterialRate => ({ id: 'm1', name: 'Cement', category: 'binding', unit: 'bag', current_rate: 400, location: 'Default (not location-specific)', rate_source: 'x', is_market_verified: false, rate_updated_at: '2026-11-01T00:00:00Z', is_active: true, ...o });
const lab = (o: Partial<LabourPublic> = {}): LabourPublic => ({ id: 'l1', name: 'A', category: 'Mason', trade: 'Mason', location: 'Guntur', experience: 5, rating: 4, completed_jobs: 3, availability: 'Available', description: '', profile_photo: null, is_demo: true, verification_status: 'sample', is_verified: false, contact: null, verified_at: null, ...o });

describe('materials: validation (mirrors the DB constraints)', () => {
  const good = { name: 'Cement', unit: 'bag', current_rate: '412.5', location: 'Guntur', rate_source: 'Local dealer quote, 3 Nov 2026', is_market_verified: false };
  it('accepts a valid rate and rounds to 2 decimals', () => { const r = validateMaterial({ ...good, current_rate: '412.456' }); expect(r.ok && r.value.current_rate).toBe(412.46); });
  it('rejects negative, non-numeric and missing fields', () => {
    for (const bad of [{ ...good, current_rate: -1 }, { ...good, current_rate: 'abc' }, { ...good, name: '' }, { ...good, unit: '' }, { ...good, rate_source: '' }]) expect(validateMaterial(bad).ok).toBe(false);
  });
  it('a rate cannot be marked market-verified while its source is the built-in planning default', () => {
    expect(validateMaterial({ ...good, is_market_verified: true, rate_source: 'BuildPro planning default - not a market quote' }).ok).toBe(false);
    expect(validateMaterial({ ...good, is_market_verified: true }).ok).toBe(true);
  });
});

describe('materials: database rates drive the estimate; quantities still come from the plan', () => {
  const plans = generateBuildingPlans({ plot: plot(40, 60), requirements: req(['living', 'kitchen', 'dining'], 3, 2), houseType: 'Modern House', totalFloors: 1 }).plans!;
  const q = calculatePlanQuantities(plans)!;
  const seeded = [mat({ id: 'a' }), mat({ id: 'b', name: 'Bricks / Blocks', unit: 'piece', current_rate: 8 }), mat({ id: 'c', name: 'Electrical materials', unit: 'per sq ft built-up', current_rate: 70 }), mat({ id: 'd', name: 'Plumbing materials', unit: 'per sq ft built-up', current_rate: 50 })];
  it('electrical + plumbing are priced per sq ft built-up from their own stored rows', () => {
    const m = calculateMaterials(1000, q, ratesFromMaterials(seeded));
    expect(m.find(x => x.name === 'Electrical materials')!.cost).toBe(70000); expect(m.find(x => x.name === 'Plumbing materials')!.cost).toBe(50000);
  });
  it('a changed stored rate changes the cost but not the quantity', () => {
    const a = calculateMaterials(1000, q, ratesFromMaterials(seeded)).find(x => x.name === 'Bricks / Blocks')!;
    const b = calculateMaterials(1000, q, ratesFromMaterials(seeded.map(r => (r.name === 'Bricks / Blocks' ? { ...r, current_rate: 16 } : r)))).find(x => x.name === 'Bricks / Blocks')!;
    expect(b.quantity).toBe(a.quantity); expect(b.cost).toBe(Math.round(a.quantity * 16));
  });
  it('location-specific rates beat the default, inactive rows are ignored, and provenance is reported', () => {
    const rows = [mat({ id: 'a' }), mat({ id: 'b', location: 'Guntur', current_rate: 450, is_market_verified: true, rate_updated_at: '2026-10-01T00:00:00Z' }), mat({ id: 'c', location: 'Guntur', current_rate: 999, is_active: false })];
    const s = ratesFromMaterials(rows, 'guntur'); expect(s.rates.Cement).toBe(450); expect(s.verifiedCount).toBe(1); expect(s.oldestUpdate).toBe('2026-10-01T00:00:00Z');
    expect(ratesFromMaterials(rows, 'Hyderabad').rates.Cement).toBe(400); expect(ratesFromMaterials(rows).location).toBeNull();
  });
});

describe('labour: sample records are never presented as verified', () => {
  const rows = [lab({ id: '1', name: 'Demo Raju', rating: 5 }), lab({ id: '2', name: 'Real Ravi', is_demo: false, verification_status: 'verified', is_verified: true, contact: '+91 90000 00000', rating: 3 }), lab({ id: '3', name: 'Demo Sita', category: 'Electrician', trade: 'Electrician', location: 'Vijayawada', experience: 12, availability: 'Busy' })];
  it('verified real records sort before higher-rated demo records', () => { expect(sortLabour(rows).map(r => r.name)).toEqual(['Real Ravi', 'Demo Raju', 'Demo Sita']); });
  it('filters by trade, location, experience, availability, verified-only and text', () => {
    expect(filterLabour(rows, { ...NO_LABOUR_FILTERS, category: 'Electrician' }).map(r => r.id)).toEqual(['3']);
    expect(filterLabour(rows, { ...NO_LABOUR_FILTERS, location: 'guntur' }).map(r => r.id)).toEqual(['1', '2']);
    expect(filterLabour(rows, { ...NO_LABOUR_FILTERS, minExperience: 10 }).map(r => r.id)).toEqual(['3']);
    expect(filterLabour(rows, { ...NO_LABOUR_FILTERS, availability: 'Busy' }).map(r => r.id)).toEqual(['3']);
    expect(filterLabour(rows, { ...NO_LABOUR_FILTERS, verifiedOnly: true }).map(r => r.id)).toEqual(['2']);
    expect(filterLabour(rows, { ...NO_LABOUR_FILTERS, query: 'ravi' }).map(r => r.id)).toEqual(['2']);
  });
  it('validates admin input (contact format, ranges, availability)', () => {
    const good = { name: 'X', category: 'Mason', location: 'Guntur', experience: 4, contact: '+91 90000 00000' };
    expect(validateLabour(good).ok).toBe(true);
    for (const bad of [{ ...good, contact: 'abc' }, { ...good, experience: 99 }, { ...good, rating: 6 }, { ...good, availability: 'Maybe' }, { ...good, name: '' }, { ...good, completed_jobs: 1.5 }]) expect(validateLabour(bad).ok).toBe(false);
  });
  it('a new labour record is saved as NOT demo and PENDING (never auto-verified)', async () => {
    const f = createFakeSupabase('admin'); const v = validateLabour({ name: 'New Worker', category: 'Mason', location: 'Guntur', experience: 3, contact: '+91 90000 00000' });
    if (!v.ok) throw new Error('invalid'); await saveLabour(f.client as never, v.value);
    expect(f.db.tables.labour[0].is_demo).toBe(false); expect(f.db.tables.labour[0].verification_status).toBe('pending');
  });
  it('verification goes through the admin function and surfaces its refusal (e.g. sample records)', async () => {
    const f = createFakeSupabase('admin');
    f.db.rpcHandlers = { admin_set_labour_verification: a => (a.p_id === 'demo' ? { data: null, error: { code: '22023', message: 'Sample/demo records can never be marked verified.' } } : { data: null, error: null }) };
    await setLabourVerification(f.client as never, 'real', 'verified');
    await expect(setLabourVerification(f.client as never, 'demo', 'verified')).rejects.toThrow(/never be marked verified/);
  });
});

describe('admin and backend calls fail loudly', () => {
  it('materials: load/save/delete report permission problems instead of pretending', async () => {
    const f = createFakeSupabase('u'); f.db.tables.materials = [toRow(mat())];
    expect((await fetchMaterials(f.client as never)).length).toBe(1);
    f.db.failures.add('materials.update'); await expect(saveMaterial(f.client as never, { id: 'm1', name: 'Cement', category: 'x', unit: 'bag', current_rate: 1, location: 'L', rate_source: 's', is_market_verified: false, is_active: true })).rejects.toBeDefined();
    await expect(deleteMaterial(f.client as never, 'nonexistent')).rejects.toThrow(/Nothing was deleted/);
  });
  it('platform stats surface the admin-only refusal as a permission message', async () => {
    const f = createFakeSupabase('u'); f.db.rpcHandlers = { admin_platform_stats: () => ({ data: null, error: { code: '42501', message: 'Administrator access required' } }) };
    await expect(fetchPlatformStats(f.client as never)).rejects.toThrow(/permission/);
  });
  it('project notes are length-checked client side and go through the ownership-checked function', async () => {
    const f = createFakeSupabase('u'); f.db.rpcHandlers = { add_project_update: () => ({ data: null, error: null }) };
    await addProjectNote(f.client as never, 'p1', 'Foundation poured'); expect(f.db.calls).toContain('rpc.add_project_update');
    await expect(addProjectNote(f.client as never, 'p1', '   ')).rejects.toThrow(/between 1 and 500/); await expect(addProjectNote(f.client as never, 'p1', 'x'.repeat(501))).rejects.toThrow();
  });
  it('contact form: validates input and surfaces failures', async () => {
    expect(validateContact({ name: 'A', email: 'bad', message: 'hello there' }).ok).toBe(false);
    expect(validateContact({ name: 'A', email: 'a@b.co', message: 'hi' }).ok).toBe(false);
    const v = validateContact({ name: 'A', email: 'a@b.co', message: 'hello there' }); if (!v.ok) throw new Error('x');
    const f = createFakeSupabase('u'); await submitContactMessage(f.client as never, v.value); expect(f.db.tables.contact_messages.length).toBe(1);
    f.db.failures.add('contact_messages.insert'); await expect(submitContactMessage(f.client as never, v.value)).rejects.toThrow(/Could not send/);
  });
  it('profile: loads (null when the migration is missing) and saves', async () => {
    const f = createFakeSupabase('u1'); expect(await fetchProfile(f.client as never, 'u1')).toBeNull();
    f.db.tables.profiles = [{ id: 'u1', full_name: '', phone: null, city: null, role: 'user' }];
    const p = await saveProfile(f.client as never, 'u1', { full_name: 'Asha', phone: '+91 90000 00000', city: 'Guntur' }); expect(p.full_name).toBe('Asha');
  });
  it('fetchLabourPublic returns the masked view rows as-is', async () => {
    const f = createFakeSupabase('u'); f.db.tables.labour_public = [toRow(lab())]; const r = await fetchLabourPublic(f.client as never); expect(r[0].contact).toBeNull();
  });
});
