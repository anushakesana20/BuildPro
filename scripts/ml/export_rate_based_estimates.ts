/**
 * Runs the app's REAL plan generator and REAL rate-based cost engine for every house type in HOUSE_TYPES over several project
 * configurations and writes the results to ml_report/rate_based_estimates.json (read by make_comparison_report.py).
 *
 *   npx tsx --tsconfig tsconfig.app.json scripts/ml/export_rate_based_estimates.ts
 *
 * Rates: material rates are the planning-default rows seeded by supabase/migrations/20261101000002 (parsed from that file, not retyped);
 * labour rates are the bundled A.P. SoR 2026-27 government reference rows; "other" = the Cost Estimator's default (50,000). If your own
 * Materials & Rates table holds different rates your in-app estimate will differ from this report.
 */
import fs from 'node:fs';
import path from 'node:path';
import { HOUSE_TYPES } from '../../src/data/constants';
import { generateBuildingPlans } from '../../src/utils/floorplan/generate';
import { builtUpAreaFromPlans, calculatePlanQuantities } from '../../src/utils/floorplan/quantities';
import { calculateLabour, calculateMaterials, labourRatesFromGov, ratesFromMaterials } from '../../src/utils/costEngine';
import { GOV_REFERENCE_RATES } from '../../src/data/govReferenceRates.generated';
import type { MaterialRate, PlotDetails, ProjectRequirements } from '../../src/types';

const root = process.cwd();   // run from the project folder
const sql = fs.readFileSync(path.join(root, 'supabase/migrations/20261101000002_materials_labour_designs_updates.sql'), 'utf8');
const seed = [...sql.matchAll(/^\s*\('([^']+)',\s*'([^']+)',\s*'([^']+)',\s*(\d+),\s*'([^']+)',\s*'([^']+)',\s*(true|false)\)/gm)];
if (seed.length !== 9) throw new Error(`expected 9 seeded materials, parsed ${seed.length}`);
const rows: MaterialRate[] = seed.map((m, i) => ({ id: `seed-${i}`, name: m[1], category: m[2], unit: m[3], current_rate: Number(m[4]), location: m[5], rate_source: m[6], is_market_verified: m[7] === 'true', rate_updated_at: '2026-11-01T00:00:00Z', is_active: true }));
const rateSet = ratesFromMaterials(rows);
const labourRates = labourRatesFromGov(GOV_REFERENCE_RATES, 'bundled');
const OTHER = 50000;

const LABELS: Record<string, string> = { living: 'Living Room', dining: 'Dining Room', kitchen: 'Kitchen', utility: 'Utility', pooja: 'Pooja Room', study: 'Study Room', store: 'Store Room', balcony: 'Balcony', parking: 'Parking', family: 'Family Room', guest: 'Guest Room' };
const reqs = (sel: string[], bedrooms: number, bathrooms: number): ProjectRequirements => ({ bedrooms, bathrooms, vastu: false, rooms: Object.keys(LABELS).map(t => ({ type: t, label: LABELS[t], selected: sel.includes(t) })) } as unknown as ProjectRequirements);
const plotOf = (l: number, w: number, floors: number): PlotDetails => ({ length_ft: l, width_ft: w, floors, roadDirection: 'South', plotFacing: 'North', location: '', frontSetback: 5, rearSetback: 3, leftSetback: 3, rightSetback: 3 } as unknown as PlotDetails);

const BASE = ['living', 'kitchen', 'dining', 'parking'];
const CONFIGS = [
  { tag: 'compact 1-floor', l: 30, w: 50, floors: 1, dBed: -1, baths: 2, rooms: BASE },
  { tag: 'medium 1-floor', l: 40, w: 60, floors: 1, dBed: 0, baths: 2, rooms: [...BASE, 'pooja', 'utility'] },
  { tag: 'medium 2-floor', l: 40, w: 60, floors: 2, dBed: 0, baths: 3, rooms: [...BASE, 'study', 'utility'] },
  { tag: 'large 2-floor', l: 50, w: 80, floors: 2, dBed: 1, baths: 4, rooms: [...BASE, 'pooja', 'study', 'utility', 'store'] },
  { tag: 'large 3-floor', l: 50, w: 80, floors: 3, dBed: 1, baths: 4, rooms: [...BASE, 'study', 'utility'] },
];

const out: Record<string, unknown>[] = []; const skipped: Record<string, unknown>[] = [];
for (const h of HOUSE_TYPES) {
  for (const c of CONFIGS) {
    const bedrooms = Math.max(1, h.bedrooms + c.dBed);
    const res = generateBuildingPlans({ plot: plotOf(c.l, c.w, c.floors), requirements: reqs(c.rooms, bedrooms, c.baths), houseType: h.name, totalFloors: c.floors });
    const cfg = { house_type_id: h.id, house_type_name: h.name, config: c.tag, plot_length_ft: c.l, plot_width_ft: c.w, floors: c.floors, bedrooms, bathrooms: c.baths };
    if (!res.plans) { skipped.push({ ...cfg, reason: res.warnings[0]?.message ?? 'plan could not be generated' }); continue; }
    const builtUp = builtUpAreaFromPlans(res.plans);
    if (!builtUp) { skipped.push({ ...cfg, reason: 'no built-up area' }); continue; }
    const materials = calculateMaterials(builtUp, calculatePlanQuantities(res.plans), rateSet);
    const labour = calculateLabour(builtUp, c.floors, labourRates);
    if (materials.some(m => m.cost === null) || labour.some(l => l.cost === null)) throw new Error('unpriced line while exporting');
    const material_cost = materials.reduce((s, m) => s + (m.cost as number), 0); const labour_cost = labour.reduce((s, l) => s + (l.cost as number), 0);
    out.push({ ...cfg, builtup_area_sqft: builtUp, rate_material_cost: material_cost, rate_labour_cost: labour_cost, rate_other_cost: OTHER, rate_total_cost: material_cost + labour_cost + OTHER });
  }
}
fs.mkdirSync(path.join(root, 'ml_report'), { recursive: true });
fs.writeFileSync(path.join(root, 'ml_report/rate_based_estimates.json'), JSON.stringify({ generated_for: 'seeded planning-default material rates + bundled A.P. SoR 2026-27 labour rates', other_cost_default: OTHER, estimates: out, skipped }, null, 1));
console.log(`exported ${out.length} configurations across ${new Set(out.map(o => o.house_type_id)).size} house types; ${skipped.length} could not be generated`);
