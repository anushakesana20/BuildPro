/**
 * Pure logic of the predict-cost Edge Function (no Deno or network APIs), so it can be unit-tested in Node.
 */

export interface PredictInput {
  plot_length_ft: number;
  plot_width_ft: number;
  plot_area_sqft: number;
  floors: number;
  house_type: string;
  builtup_area_sqft: number;
}

export type ValidationResult = { ok: true; value: PredictInput } | { ok: false; errors: string[] };

const HOUSE_TYPE_MAX = 80;

/** Strict validation: unknown types, NaN, Infinity, negative or absurd values are rejected (never silently clamped). */
export function validateInput(raw: unknown): ValidationResult {
  const errors: string[] = [];
  if (raw === null || typeof raw !== 'object' || Array.isArray(raw)) return { ok: false, errors: ['Request body must be a JSON object.'] };
  const o = raw as Record<string, unknown>;
  const num = (key: string, min: number, max: number, label: string, required = true): number | null => {
    const v = o[key];
    if (v === undefined || v === null) { if (required) errors.push(`${label} is required.`); return null; }
    if (typeof v !== 'number' || !Number.isFinite(v)) { errors.push(`${label} must be a finite number.`); return null; }
    if (v < min || v > max) { errors.push(`${label} must be between ${min} and ${max}.`); return null; }
    return v;
  };
  const length = num('plot_length_ft', 5, 2000, 'Plot length (ft)');
  const width = num('plot_width_ft', 5, 2000, 'Plot width (ft)');
  const floors = num('floors', 1, 5, 'Floors');
  if (floors !== null && !Number.isInteger(floors)) errors.push('Floors must be a whole number.');
  const builtup = num('builtup_area_sqft', 50, 200000, 'Built-up area (sq ft)');
  const plotArea = num('plot_area_sqft', 25, 4000000, 'Plot area (sq ft)', false);
  const ht = o['house_type'];
  if (typeof ht !== 'string' || ht.trim().length === 0 || ht.length > HOUSE_TYPE_MAX) errors.push(`House type must be a non-empty string (max ${HOUSE_TYPE_MAX} characters).`);
  else if (/[\u0000-\u001f<>]/.test(ht)) errors.push('House type contains invalid characters.');
  if (errors.length) return { ok: false, errors };
  const area = plotArea ?? (length as number) * (width as number);
  // consistency checks that catch client bugs instead of predicting nonsense
  if (Math.abs(area - (length as number) * (width as number)) > Math.max(5, area * 0.02)) errors.push('Plot area does not match plot length x width.');
  if ((builtup as number) > area * (floors as number) * 1.05) errors.push('Built-up area cannot exceed plot area x floors.');
  if (errors.length) return { ok: false, errors };
  return { ok: true, value: { plot_length_ft: length as number, plot_width_ft: width as number, plot_area_sqft: area, floors: floors as number, house_type: (ht as string).trim(), builtup_area_sqft: builtup as number } };
}

export interface Prediction {
  estimated_material_cost: number;
  estimated_labour_cost: number;
  estimated_other_cost: number;
  estimated_total_cost: number;
  source: 'ml-random-forest' | 'temporary-heuristic';
  is_ml_prediction: boolean;
  model_version: string;
  model_name?: string;
  breakdown_method?: string;
  note: string;
  metadata: Record<string, unknown>;
}

/**
 * TEMPORARY estimate used only when no trained model service is configured. It is a flat per-sq-ft rule of thumb, NOT a trained model,
 * and is labelled as such in every response. (Per-sq-ft planning rates: materials 1800, labour 600, other 150.)
 */
export function heuristicPredict(input: PredictInput): Prediction {
  const area = input.builtup_area_sqft;
  const material = Math.round(area * 1800);
  const labour = Math.round(area * 600);
  const other = Math.round(area * 150);
  return {
    estimated_material_cost: material,
    estimated_labour_cost: labour,
    estimated_other_cost: other,
    estimated_total_cost: material + labour + other,
    source: 'temporary-heuristic',
    is_ml_prediction: false,
    model_version: 'heuristic-v1',
    note: 'Temporary rule-of-thumb estimate (flat rate per sq ft). The trained ML model is NOT connected. See docs/ML_SERVICE.md to enable it.',
    metadata: { method: 'flat_rate_per_sqft', rates_per_sqft: { material: 1800, labour: 600, other: 150 }, inputs_used: ['builtup_area_sqft'] },
  };
}

/** Validates what the Python service returned before it is trusted and forwarded. */
export function parseMlResponse(raw: unknown): { ok: true; value: Prediction } | { ok: false; error: string } {
  if (raw === null || typeof raw !== 'object') return { ok: false, error: 'ML service returned a non-object response.' };
  const r = raw as Record<string, unknown>;
  const n = (k: string) => (typeof r[k] === 'number' && Number.isFinite(r[k] as number) && (r[k] as number) >= 0 ? Math.round(r[k] as number) : null);
  const total = n('total_cost'), material = n('material_cost'), labour = n('labour_cost');
  if (total === null || material === null || labour === null) return { ok: false, error: 'ML service response is missing valid cost fields.' };
  if (total > 1e11) return { ok: false, error: 'ML service returned an implausible total.' };
  const other = Math.max(0, total - material - labour);
  const version = typeof r['model_version'] === 'string' && r['model_version'] ? (r['model_version'] as string).slice(0, 80) : null;
  if (!version) return { ok: false, error: 'ML service response has no model_version.' };
  return {
    ok: true,
    value: {
      estimated_material_cost: material,
      estimated_labour_cost: labour,
      estimated_other_cost: other,
      estimated_total_cost: total,
      source: 'ml-random-forest',
      is_ml_prediction: true,
      model_version: version,
      model_name: typeof r['model_name'] === 'string' ? (r['model_name'] as string).slice(0, 80) : undefined,
      breakdown_method: typeof r['breakdown_method'] === 'string' ? (r['breakdown_method'] as string).slice(0, 120) : undefined,
      note: typeof r['note'] === 'string' ? (r['note'] as string).slice(0, 300) : 'Prediction from the trained model service.',
      metadata: typeof r['metadata'] === 'object' && r['metadata'] !== null ? (r['metadata'] as Record<string, unknown>) : {},
    },
  };
}

/** CORS: only origins listed in ALLOWED_ORIGINS (comma separated) are echoed back. No wildcard in production. */
export function parseAllowedOrigins(env: string | undefined): string[] {
  return (env ?? '').split(',').map(s => s.trim()).filter(Boolean);
}
export function corsHeadersFor(origin: string | null, allowed: string[]): Record<string, string> {
  const base: Record<string, string> = {
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'authorization, content-type, x-client-info, apikey',
    'Access-Control-Max-Age': '600',
    'Vary': 'Origin',
  };
  if (origin && allowed.includes(origin)) base['Access-Control-Allow-Origin'] = origin;
  return base;
}
export function isOriginAllowed(origin: string | null, allowed: string[]): boolean {
  // requests without an Origin header (server-to-server, curl) are not browser CORS requests; they still need a valid JWT
  return origin === null || allowed.includes(origin);
}
