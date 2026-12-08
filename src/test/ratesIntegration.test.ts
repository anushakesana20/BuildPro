// Materials & Rates -> Cost Estimator and Labour Rates -> Cost Estimator integration (pure logic; no network).
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { calculateMaterials, calculateLabour, calculateTotalCost, ratesFromMaterials, labourRatesFromGov, normalizeUnit } from '../utils/costEngine';
import { calculatePlanQuantities } from '../utils/floorplan/quantities';
import { generateBuildingPlans } from '../utils/floorplan/generate';
import { plot, req } from '../utils/floorplan/__tests__/helpers';
import { GOV_REFERENCE_RATES } from '../data/govReferenceRates.generated';
import { HOUSE_TYPES, LABOUR_TYPES, MATERIALS_BASE } from '../data/constants';
import { predictCostMl, mlHouseTypeId, describeTrainingRows } from '../lib/mlApi';
import type { MaterialRate, GovReferenceRate } from '../types';

const DEF = 'Default (not location-specific)';
const mat = (name: string, unit: string, rate: number, o: Partial<MaterialRate> = {}): MaterialRate => ({ id: `${name}-${o.location ?? 'd'}`, name, category: 'x', unit, current_rate: rate, location: DEF, rate_source: 'BuildPro planning default - not a market quote', is_market_verified: false, rate_updated_at: '2026-11-01T00:00:00Z', is_active: true, ...o });
const ALL = (over: Record<string, number> = {}): MaterialRate[] => [
  mat('Cement', 'bag (50 kg)', over.Cement ?? 400), mat('Sand', 'cubic ft', 60), mat('Bricks / Blocks', 'piece', 8), mat('Steel (TMT)', 'kg', 75), mat('Paint', 'litre', 350),
  mat('Tiles / Flooring', 'sq ft', 60), mat('Aggregate', 'cubic ft', 45), mat('Electrical materials', 'per sq ft built-up', 70), mat('Plumbing materials', 'per sq ft built-up', 50),
];
const SEL = ['living', 'kitchen', 'dining', 'parking'];
const plansOf = (floors = 1, beds = 3) => {
  const r = generateBuildingPlans({ plot: plot(40, 60, floors), requirements: req(SEL, beds, 2), houseType: floors > 1 ? 'Duplex' : '3 BHK', totalFloors: floors });
  if (!r.plans) throw new Error('plan generation failed: ' + JSON.stringify(r.warnings));
  return r.plans;
};

describe('Materials & Rates -> Cost Estimator', () => {
  const q = calculatePlanQuantities(plansOf())!;
  const area = 1200;
  it('every material cost is exactly quantity x the stored active rate', () => {
    const rs = ratesFromMaterials(ALL()); const items = calculateMaterials(area, q, rs);
    expect(items).toHaveLength(MATERIALS_BASE.length);
    for (const m of items) { expect(m.rate).toBe(rs.rates[m.name]); expect(m.cost).toBe(Math.round(m.quantity * (m.rate as number))); expect(m.rateInfo).toBeDefined(); }
  });
  it('updating a rate in the table changes the estimate (the estimator reads the same rows)', () => {
    const before = calculateMaterials(area, q, ratesFromMaterials(ALL())).find(x => x.name === 'Cement')!;
    const after = calculateMaterials(area, q, ratesFromMaterials(ALL({ Cement: 500 }))).find(x => x.name === 'Cement')!;
    expect(after.rate).toBe(500); expect(after.quantity).toBe(before.quantity); expect(after.cost).toBe(Math.round(before.quantity * 500)); expect(after.cost).toBeGreaterThan(before.cost as number);
  });
  it('NO fake fallback: a missing rate gives rate=null, cost=null and an incomplete total', () => {
    const rows = ALL().filter(x => x.name !== 'Steel (TMT)');
    const items = calculateMaterials(area, q, ratesFromMaterials(rows)); const steel = items.find(x => x.name === 'Steel (TMT)')!;
    expect(steel.rate).toBeNull(); expect(steel.cost).toBeNull(); expect(steel.rateProblem).toMatch(/No active rate/);
    const t = calculateTotalCost(items, []); expect(t.incomplete).toBe(true); expect(t.missing).toContain('Steel (TMT)');
  });
  it('with no rates loaded at all nothing is priced', () => {
    const items = calculateMaterials(area, q, null); expect(items.every(m => m.cost === null)).toBe(true); expect(calculateTotalCost(items, []).materialCost).toBe(0);
  });
  it('inactive rows are ignored (so deactivating a rate removes it from the estimate)', () => {
    const rows = ALL().map(x => (x.name === 'Sand' ? { ...x, is_active: false } : x));
    expect(calculateMaterials(area, q, ratesFromMaterials(rows)).find(x => x.name === 'Sand')!.cost).toBeNull();
  });
  it('a rate whose unit does not match the quantity unit is refused, not multiplied', () => {
    const rows = ALL().map(x => (x.name === 'Cement' ? { ...x, unit: 'tonne' } : x));
    const c = calculateMaterials(area, q, ratesFromMaterials(rows)).find(x => x.name === 'Cement')!; expect(c.cost).toBeNull(); expect(c.rateProblem).toMatch(/tonne/);
  });
  it('unit normalisation: "bag (50 kg)" = "bags", "per sq ft built-up" = "sq ft built-up"', () => {
    expect(normalizeUnit('bag (50 kg)')).toBe('bag'); expect(normalizeUnit('Bags')).toBe('bag'); expect(normalizeUnit('per sq ft built-up')).toBe(normalizeUnit('sq ft built-up'));
  });
  it('location-specific row wins and the source, unit, location and date are reported', () => {
    const rows = [...ALL(), mat('Cement', 'bag', 455, { location: 'Guntur', rate_source: 'Dealer quote 3 Nov 2026', is_market_verified: true, rate_updated_at: '2026-11-03T00:00:00Z' })];
    const c = calculateMaterials(area, q, ratesFromMaterials(rows, 'Guntur')).find(x => x.name === 'Cement')!;
    expect(c.rate).toBe(455); expect(c.rateInfo).toMatchObject({ kind: 'market_verified', location: 'Guntur', source: 'Dealer quote 3 Nov 2026', unit: 'bag', effectiveDate: '2026-11-03T00:00:00Z' });
    expect(calculateMaterials(area, q, ratesFromMaterials(rows, 'Tenali')).find(x => x.name === 'Cement')!.rateInfo?.kind).toBe('planning_default');
  });
  it('quantities follow the plan: a bigger plan (2 floors) needs more bricks/tiles; same rates', () => {
    const q2 = calculatePlanQuantities(plansOf(2, 4))!; const rs = ratesFromMaterials(ALL());
    const a = calculateMaterials(1200, q, rs), b = calculateMaterials(2400, q2, rs);
    for (const n of ['Bricks / Blocks', 'Tiles / Flooring', 'Cement']) expect(b.find(x => x.name === n)!.quantity).toBeGreaterThan(a.find(x => x.name === n)!.quantity);
  });
});

describe('Labour Rates -> Cost Estimator', () => {
  const rates = labourRatesFromGov(GOV_REFERENCE_RATES, 'bundled');
  it('every estimator trade maps to a real government "per day" labour rate', () => {
    for (const l of LABOUR_TYPES) { const e = rates.byCode[l.govCode]; expect(e).toBeDefined(); expect(e.rate).toBeGreaterThan(0); expect(normalizeUnit(e.unit)).toBe('day'); }
  });
  it('labour cost = workers x days x the government day rate; the rate is labelled "government reference"', () => {
    const items = calculateLabour(2000, 2, rates);
    for (const it of items) { expect(it.cost).toBe(it.days * it.workers * (it.rate as number)); expect(it.rateInfo?.kind).toBe('government_reference'); expect(it.rateInfo?.effectiveDate).toBeTruthy(); }
    expect(items.find(i => i.name === 'Mason')!.rate).toBe(rates.byCode['LAB-00011'].rate);
  });
  it('days/workers scale with area and floors', () => {
    const small = calculateLabour(800, 1, rates).find(i => i.name === 'Mason')!, big = calculateLabour(3200, 2, rates).find(i => i.name === 'Mason')!;
    expect(big.days).toBeGreaterThan(small.days);
  });
  it('an administrator changing the labour rate row changes the estimate', () => {
    const rows = GOV_REFERENCE_RATES.map(r => (r.code === 'LAB-00011' ? ({ ...r, rate: 1000 } as GovReferenceRate) : r));
    const m = calculateLabour(1500, 1, labourRatesFromGov(rows)).find(i => i.name === 'Mason')!; expect(m.rate).toBe(1000); expect(m.cost).toBe(m.days * m.workers * 1000);
  });
  it('NO fake fallback: without a labour rate the line is unpriced and the total incomplete', () => {
    const items = calculateLabour(1500, 1, labourRatesFromGov([])); expect(items.every(i => i.cost === null && i.rate === null)).toBe(true);
    expect(calculateTotalCost([], items).incomplete).toBe(true);
  });
  it('a null-rate government row (e.g. sand DLSC) is never used as a price', () => {
    const rows = GOV_REFERENCE_RATES.map(r => (r.code === 'LAB-00004' ? ({ ...r, rate: null } as GovReferenceRate) : r));
    expect(calculateLabour(1500, 1, labourRatesFromGov(rows)).find(i => i.name === 'Carpenter')!.cost).toBeNull();
  });
});

describe('no hardcoded prices', () => {
  const read = (f: string) => fs.readFileSync(path.resolve(__dirname, '../..', f), 'utf8');
  it('constants hold quantity factors only: no rate/price/wage fields', () => {
    const c = read('src/data/constants.ts'); const block = c.slice(c.indexOf('export const MATERIALS_BASE'), c.indexOf('export const LABOUR_CATEGORIES')).replace(/\/\*[\s\S]*?\*\//g, '');
    expect(block).not.toMatch(/\brate:\s*\d|\bwage|\bprice/i);
  });
  it('the cost engine and the estimator page contain no numeric price literals or manual rate editing', () => {
    const e = read('src/utils/costEngine.ts'); expect(e).not.toMatch(/fallback\s*=|\?\?\s*\d{2,}|:\s*\d{3,}\s*[,}]/);
    const p = read('src/pages/CostEstimator.tsx'); expect(p).not.toMatch(/updateMaterialRate|updateLabourRate|MATERIALS_BASE|LABOUR_TYPES/); expect(p).toMatch(/useMaterialRates/); expect(p).toMatch(/labourRatesFromGov/);
  });
  it('Materials & Rates page and the estimator use the same function and the same hook', () => {
    expect(read('src/pages/Materials.tsx')).toMatch(/calculateMaterials\(builtUpArea, calculatePlanQuantities\(floorPlans\), rateSet\)/);
    expect(read('src/pages/CostEstimator.tsx')).toMatch(/calculateMaterials\(builtUpArea, calculatePlanQuantities\(floorPlans\), rateSet\)/);
  });
  it('the ML result is displayed separately and never added to the totals', () => {
    const p = read('src/pages/CostEstimator.tsx'); expect(p).toMatch(/EXPERIMENTAL/); expect(p).not.toMatch(/totals\s*=\s*calculateTotalCost\([^)]*mlPrediction/);
  });
});

describe('ML API client', () => {
  const input = { plot_length_ft: 40, plot_width_ft: 60, floors: 2, house_type: 'Contemporary House', bedrooms: 3, bathrooms: 3, builtup_area_sqft: 3000 };
  const resp = (status: number, body: unknown, seen?: { body?: string }) => (async (_u: unknown, init?: { body?: string }) => { if (seen) seen.body = init?.body; return { ok: status < 400, status, json: async () => body }; }) as unknown as typeof fetch;
  const ok = { predicted_material_cost: 3, predicted_labour_cost: 1, predicted_other_cost: 1, predicted_total_cost: 5, experimental: true, components_sum_to_total: true, input_warnings: [] };
  it('returns the server prediction unchanged', async () => { expect((await predictCostMl(input, resp(200, ok))).predicted_total_cost).toBe(5); });
  it('sends the house type ID, not the display name the app stores', async () => {
    const seen: { body?: string } = {}; await predictCostMl(input, resp(200, ok, seen)); expect(JSON.parse(seen.body as string).house_type).toBe('contemporary-house');
  });
  it('every house type in the app maps to the id the model was trained on, by name and by id', () => {
    const py = JSON.parse(fs.readFileSync(path.resolve(__dirname, '../../house_types.json'), 'utf8')).house_types as { id: string; name: string }[];
    expect(py.map(t => t.id)).toEqual(HOUSE_TYPES.map(t => t.id)); expect(HOUSE_TYPES).toHaveLength(15);
    for (const h of HOUSE_TYPES) { expect(mlHouseTypeId(h.name)).toBe(h.id); expect(mlHouseTypeId(h.id)).toBe(h.id); expect(mlHouseTypeId(`  ${h.name.toUpperCase()} `)).toBe(h.id); }
  });
  it('an unsupported house type is refused before any request', async () => {
    let called = false; const f = (async () => { called = true; return { ok: true, status: 200, json: async () => ok }; }) as unknown as typeof fetch;
    await expect(predictCostMl({ ...input, house_type: 'Castle' }, f)).rejects.toThrow(/not a house type the ML model supports/); expect(called).toBe(false); expect(mlHouseTypeId('Castle')).toBeNull();
  });
  it('explains an unreachable server instead of inventing a number', async () => {
    await expect(predictCostMl(input, (async () => { throw new TypeError('fetch failed'); }) as unknown as typeof fetch)).rejects.toThrow(/python ml_api.py/);
  });
  it('explains a missing model (503) and bad input (400)', async () => {
    await expect(predictCostMl(input, resp(503, { error: 'Model not loaded.' }))).rejects.toThrow(/train_model.py/);
    await expect(predictCostMl(input, resp(400, { error: 'Invalid input.', details: 'floors must be between 1 and 5.' }))).rejects.toThrow(/floors must be/);
  });
  it('describes the training size safely, including when the server did not report it (null)', () => {
    expect(describeTrainingRows({ training_rows: 500, real_rows: 0 })).toBe('trained on 500 rows (0 real, 500 synthetic/unverified)');
    expect(describeTrainingRows({ training_rows: 540, real_rows: 40 })).toBe('trained on 540 rows (40 real, 500 synthetic/unverified)');
    expect(describeTrainingRows({ training_rows: null, real_rows: 0 })).toBe('training size not reported');
    expect(describeTrainingRows({ training_rows: 100, real_rows: 250 })).toBe('trained on 100 rows (100 real, 0 synthetic/unverified)');   // inconsistent input never yields a negative count
  });
  it('rejects a malformed response and parts that do not add up to the total', async () => {
    await expect(predictCostMl(input, resp(200, { hello: 1 }))).rejects.toThrow(/unexpected/);
    await expect(predictCostMl(input, resp(200, { ...ok, predicted_total_cost: 99 }))).rejects.toThrow(/do not add up/);
  });
});
