/**
 * Client for the local Python ML API (ml_api.py). The result is EXPERIMENTAL and is shown separately from the rate-based estimate;
 * it never feeds into the quantity x rate totals. Every failure is reported with its reason; no number is invented.
 */
export const ML_API_URL: string = ((import.meta as unknown as { env?: Record<string, string | undefined> }).env?.VITE_ML_API_URL ?? 'http://127.0.0.1:5000').replace(/\/+$/, '');

import { HOUSE_TYPES } from '@/data/constants';

export interface MlMetrics { train_rows: number; test_rows: number; mae: number; r2: number; mape_percent?: number; material_cost_mae?: number; labour_cost_mae?: number }
export interface MlPrediction {
  predicted_total_cost: number; predicted_material_cost: number; predicted_labour_cost: number; predicted_other_cost: number; components_sum_to_total: boolean;
  house_type_id: string; real_rows: number; input_warnings: string[];
  model_name: string; model_version: string | null; trained_at: string | null; training_rows: number | null;
  data_is_synthetic: boolean; experimental: boolean; metrics: MlMetrics | null; notice: string;
}
export interface MlInput { plot_length_ft: number; plot_width_ft: number; floors: number; house_type: string; bedrooms: number; bathrooms: number; builtup_area_sqft: number }
export interface MlRetrainResult { retrained: boolean; model_version: string; trained_at: string; training_rows: number; metrics: MlMetrics }

const UNREACHABLE = `The ML server is not running. Start it with  python ml_api.py  (see ML_SETUP_WINDOWS.md), then try again.`;

async function call<T>(path: string, init?: RequestInit, fetchImpl: typeof fetch = fetch): Promise<T> {
  let res: Response;
  try { res = await fetchImpl(`${ML_API_URL}${path}`, init); } catch { throw new Error(UNREACHABLE); }
  const body = await res.json().catch(() => null) as Record<string, unknown> | null;
  if (!res.ok) {
    const detail = [body?.details, body?.problem, body?.error].find(x => typeof x === 'string') as string | undefined;
    throw new Error(res.status === 503 ? `The ML model is not available. ${detail ?? ''} Run  python train_model.py  and restart ml_api.py.`.trim() : detail ?? `The ML server returned an error (${res.status}).`);
  }
  return body as T;
}

const key = (v: string) => v.toLowerCase().replace(/[^a-z0-9]+/g, '');
/** The app stores the house type's DISPLAY NAME ("Contemporary House"); the model uses the id ("contemporary-house"). Returns null for anything that is not a BuildPro house type. */
export function mlHouseTypeId(nameOrId: string): string | null {
  const k = key(nameOrId ?? '');
  const h = HOUSE_TYPES.find(t => key(t.id) === k || key(t.name) === k);
  return h?.id ?? null;
}

/** Text for the model's training size. `training_rows` can be null when the server did not report it: say so instead of doing arithmetic on null. */
export function describeTrainingRows(p: Pick<MlPrediction, 'training_rows' | 'real_rows'>): string {
  const total = p.training_rows;
  if (total === null || !Number.isFinite(total)) return 'training size not reported';
  const real = Number.isFinite(p.real_rows) ? Math.min(Math.max(0, p.real_rows), total) : 0;
  return `trained on ${total} rows (${real} real, ${total - real} synthetic/unverified)`;
}

export function predictCostMl(input: MlInput, fetchImpl?: typeof fetch): Promise<MlPrediction> {
  const id = mlHouseTypeId(input.house_type);
  if (!id) return Promise.reject(new Error(`"${input.house_type}" is not a house type the ML model supports, so no prediction is made.`));
  input = { ...input, house_type: id };
  return call<MlPrediction>('/api/predict', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(input) }, fetchImpl)
    .then(r => {
      if (typeof r?.predicted_total_cost !== 'number' || typeof r?.predicted_material_cost !== 'number' || typeof r?.predicted_labour_cost !== 'number' || typeof r?.predicted_other_cost !== 'number') throw new Error('The ML server returned an unexpected response.');
      if (r.predicted_material_cost + r.predicted_labour_cost + r.predicted_other_cost !== r.predicted_total_cost) throw new Error('The ML server returned parts that do not add up to its total, so the result was discarded.');
      return r;
    });
}
export function retrainMl(fetchImpl?: typeof fetch): Promise<MlRetrainResult> { return call<MlRetrainResult>('/api/retrain', { method: 'POST' }, fetchImpl); }
