import type { PlanQuantities } from '@/utils/floorplan/quantities';
import type { MaterialItem, LabourItem, MaterialRate, GovReferenceRate, RateInfo } from '@/types';
import { MATERIALS_BASE, LABOUR_TYPES } from '@/data/constants';

/**
 * Cost engine. It contains NO prices.
 *   material cost = quantity (from the plan take-off / built-up area)  x  active rate from the `materials` table (Materials & Rates)
 *   labour cost   = workers x days (labour quantity model)             x  active day rate from the Labour Rates (government reference table)
 * When no usable rate exists the line has rate = null and cost = null and the problem is reported; nothing is substituted.
 */

export interface MaterialRateEntry {
  name: string; rate: number; unit: string; location: string; source: string; isMarketVerified: boolean; updatedAt: string | null; id: string;
}
export interface RateSet {
  /** active rate per material name (location-specific row first, then the default-location row) */
  entries: Record<string, MaterialRateEntry>;
  /** convenience view of `entries`: name -> rate */
  rates: Partial<Record<string, number>>;
  verifiedCount: number;
  usedCount: number;
  oldestUpdate: string | null;
  location: string | null;
}

/** Picks, for every material name, the location-specific active rate when one exists, otherwise the default-location rate. */
export function ratesFromMaterials(rows: MaterialRate[], location?: string | null): RateSet {
  const loc = (location ?? '').trim().toLowerCase();
  const best = new Map<string, MaterialRate>();
  for (const r of rows.filter(x => x.is_active)) {
    const cur = best.get(r.name);
    const isLoc = loc !== '' && r.location.trim().toLowerCase() === loc;
    const curIsLoc = cur ? loc !== '' && cur.location.trim().toLowerCase() === loc : false;
    if (!cur || (isLoc && !curIsLoc)) best.set(r.name, r);
  }
  const entries: Record<string, MaterialRateEntry> = {}; const rates: Partial<Record<string, number>> = {};
  for (const [name, r] of best) {
    const rate = Number(r.current_rate);
    entries[name] = { name, rate, unit: r.unit, location: r.location, source: r.rate_source, isMarketVerified: r.is_market_verified, updatedAt: r.rate_updated_at ?? null, id: r.id };
    rates[name] = rate;
  }
  const used = [...best.values()];
  const dates = used.map(r => r.rate_updated_at).filter(Boolean).sort();
  return { entries, rates, verifiedCount: used.filter(r => r.is_market_verified).length, usedCount: used.length, oldestUpdate: dates[0] ?? null, location: loc ? location ?? null : null };
}

const UNIT_ALIASES: Record<string, string> = {
  bags: 'bag', pieces: 'piece', pcs: 'piece', nos: 'piece', litres: 'litre', liter: 'litre', liters: 'litre', l: 'litre', kgs: 'kg',
  'cu ft': 'cubic ft', cft: 'cubic ft', 'cubic feet': 'cubic ft', cuft: 'cubic ft', sqft: 'sq ft', 'sq.ft': 'sq ft', 'square feet': 'sq ft',
  'sqft built-up': 'sq ft built-up', 'sq ft built up': 'sq ft built-up', 'sq.ft built-up': 'sq ft built-up',
};
/** "bag (50 kg)" -> "bag", "per sq ft built-up" -> "sq ft built-up", "Bags" -> "bag" */
export function normalizeUnit(u: string): string {
  let x = u.toLowerCase().replace(/\([^)]*\)/g, ' ').replace(/^\s*per\s+/, '').replace(/\s+/g, ' ').trim();
  return UNIT_ALIASES[x] ?? x;
}

const info = (e: MaterialRateEntry): RateInfo => ({ kind: e.isMarketVerified ? 'market_verified' : 'planning_default', source: e.source, unit: e.unit, location: e.location, effectiveDate: e.updatedAt, ref: e.id });

function priced(name: string, unit: string, quantity: number, rateName: string, rs: RateSet | null | undefined): MaterialItem {
  const e = rs?.entries[rateName];
  if (!e) return { name, unit, quantity, rate: null, cost: null, rateProblem: `No active rate for "${rateName}" in Materials & Rates.` };
  if (!Number.isFinite(e.rate) || e.rate < 0) return { name, unit, quantity, rate: null, cost: null, rateProblem: `The stored rate for "${rateName}" is not a valid number.` };
  if (normalizeUnit(e.unit) !== normalizeUnit(unit)) return { name, unit, quantity, rate: null, cost: null, rateProblem: `The stored rate for "${rateName}" is per "${e.unit}" but the quantity is in "${unit}". Not multiplied.` };
  return { name, unit, quantity, rate: e.rate, cost: Math.round(quantity * e.rate), rateInfo: info(e) };
}

/** quantity x rate for every material. Quantities that depend on drawn geometry come from the plan take-off, the rest are per-sq-ft factors. */
export function calculateMaterials(builtUpArea: number, plan: PlanQuantities | null | undefined, rateSet: RateSet | null | undefined): MaterialItem[] {
  return MATERIALS_BASE.map(m => {
    let q: number | null = null;
    if (plan) q = m.name === 'Bricks / Blocks' ? plan.bricks : m.name === 'Paint' ? plan.paintLitres : m.name === 'Tiles / Flooring' ? plan.floorTileArea : null;
    const quantity = q !== null ? q : Math.round(builtUpArea * m.ratePerSqft);
    return priced(m.name, m.unit, quantity, m.rateName, rateSet);
  });
}

// ---- labour rates (government reference) -----------------------------------------------------------------------------
export interface LabourRateEntry { code: string; name: string; rate: number; unit: string; rateYear: string; effectiveFrom: string | null; source: string }
export interface LabourRateSet { byCode: Record<string, LabourRateEntry>; origin: string }

/** Active labour rates: for every code the most recent rate year that has a numeric "per day" rate. */
export function labourRatesFromGov(rows: GovReferenceRate[], origin = 'database'): LabourRateSet {
  const byCode: Record<string, LabourRateEntry> = {};
  for (const r of rows) {
    if (r.kind !== 'labour' || r.rate === null || !Number.isFinite(Number(r.rate))) continue;
    const cur = byCode[r.code];
    if (cur && cur.rateYear >= r.rate_year) continue;
    byCode[r.code] = { code: r.code, name: r.name, rate: Number(r.rate), unit: r.unit, rateYear: r.rate_year, effectiveFrom: r.effective_from ?? null, source: r.source_document };
  }
  return { byCode, origin };
}

export function calculateLabour(builtUpArea: number, floors: number, labourRates: LabourRateSet | null | undefined): LabourItem[] {
  const areaPerFloor = builtUpArea / Math.max(1, floors);
  return LABOUR_TYPES.map(l => {
    const days = Math.ceil((areaPerFloor / 100) * l.daysPerFloor * floors);
    const workers = l.workersPerFloor * Math.max(1, Math.ceil(floors / 2));
    const e = labourRates?.byCode[l.govCode];
    if (!e) return { name: l.name, category: l.category, days, workers, rate: null, cost: null, rateProblem: `No active labour rate (${l.govCode}) is available.` };
    if (normalizeUnit(e.unit) !== 'day') return { name: l.name, category: l.category, days, workers, rate: null, cost: null, rateProblem: `Labour rate ${l.govCode} is per "${e.unit}", not per day.` };
    const rateInfo: RateInfo = { kind: 'government_reference', source: `${e.name} - ${e.source}`, unit: e.unit, location: 'Andhra Pradesh (schedule rate)', effectiveDate: e.effectiveFrom, ref: e.code };
    return { name: l.name, category: l.category, days, workers, rate: e.rate, cost: days * workers * e.rate, rateInfo };
  });
}

export function calculateTotalCost(materials: MaterialItem[], labour: LabourItem[], otherCost: number = 0) {
  const materialCost = materials.reduce((sum, m) => sum + (m.cost ?? 0), 0);
  const labourCost = labour.reduce((sum, l) => sum + (l.cost ?? 0), 0);
  const missing = [...materials.filter(m => m.cost === null).map(m => m.name), ...labour.filter(l => l.cost === null).map(l => l.name)];
  const totalCost = materialCost + labourCost + otherCost;
  /** when `incomplete` is true the totals EXCLUDE the listed lines and must not be presented as a full estimate */
  return { materialCost, labourCost, otherCost, totalCost, incomplete: missing.length > 0, missing };
}

export function formatCurrency(amount: number): string {
  return new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(amount);
}

export function formatNumber(n: number): string {
  return new Intl.NumberFormat('en-IN').format(n);
}
