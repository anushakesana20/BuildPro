import { describe, it, expect } from 'vitest';
import { validateInput, heuristicPredict, parseMlResponse, corsHeadersFor, parseAllowedOrigins, isOriginAllowed } from '../../supabase/functions/_shared/predictCore';

const ok = { plot_length_ft: 40, plot_width_ft: 60, plot_area_sqft: 2400, floors: 2, house_type: 'Duplex', builtup_area_sqft: 3000 };

describe('predict-cost: input validation', () => {
  it('accepts a valid request, and derives plot area when omitted', () => {
    const r = validateInput(ok); expect(r.ok).toBe(true);
    const { plot_area_sqft: _omit, ...noArea } = ok;
    const r2 = validateInput(noArea); expect(r2.ok && r2.value.plot_area_sqft).toBe(2400);
  });
  it('rejects non-objects, arrays and null', () => { for (const v of [null, 5, 'x', [], undefined]) expect(validateInput(v).ok).toBe(false); });
  it('rejects NaN, Infinity, strings-as-numbers, negatives and out-of-range values (never clamps)', () => {
    for (const [k, v] of [['plot_length_ft', NaN], ['plot_width_ft', Infinity], ['floors', '2'], ['floors', 0], ['floors', 6], ['floors', 1.5], ['builtup_area_sqft', -10], ['builtup_area_sqft', 1e9], ['plot_length_ft', 1]] as const) {
      expect(validateInput({ ...ok, [k]: v }).ok, `${k}=${String(v)}`).toBe(false);
    }
  });
  it('rejects missing required fields and reports each one', () => {
    const r = validateInput({ floors: 1 }); expect(r.ok).toBe(false);
    if (!r.ok) expect(r.errors.length).toBeGreaterThanOrEqual(4);
  });
  it('rejects bad house types (empty, too long, control/markup characters)', () => {
    for (const h of ['', '   ', 'x'.repeat(81), 'a<script>', 'bad\u0000name', 5 as unknown as string]) expect(validateInput({ ...ok, house_type: h }).ok, String(h)).toBe(false);
  });
  it('catches inconsistent client data: plot area vs dimensions, and built-up area above area x floors', () => {
    expect(validateInput({ ...ok, plot_area_sqft: 9000 }).ok).toBe(false);
    expect(validateInput({ ...ok, builtup_area_sqft: 99999 }).ok).toBe(false);
  });
});

describe('predict-cost: temporary heuristic is honest about what it is', () => {
  it('is labelled as NOT ML and says how to enable the model', () => {
    const p = heuristicPredict(validateInput(ok).ok ? (validateInput(ok) as { ok: true; value: typeof ok }).value : ok);
    expect(p.is_ml_prediction).toBe(false); expect(p.source).toBe('temporary-heuristic'); expect(p.note).toMatch(/NOT connected/);
    expect(p.estimated_total_cost).toBe(p.estimated_material_cost + p.estimated_labour_cost + p.estimated_other_cost);
  });
});

describe('predict-cost: ML service response gatekeeper', () => {
  const good = { total_cost: 5_000_000, material_cost: 3_000_000, labour_cost: 1_500_000, model_version: 'rf-2026-11-01', model_name: 'RandomForestRegressor' };
  it('accepts a well-formed response and derives "other" as the remainder', () => {
    const r = parseMlResponse(good); expect(r.ok).toBe(true);
    if (r.ok) { expect(r.value.estimated_other_cost).toBe(500_000); expect(r.value.is_ml_prediction).toBe(true); expect(r.value.model_version).toBe('rf-2026-11-01'); }
  });
  it('rejects malformed, negative, non-finite, implausible or version-less responses', () => {
    for (const bad of [null, 'x', {}, { ...good, total_cost: -1 }, { ...good, material_cost: NaN }, { ...good, total_cost: 1e12 }, { ...good, model_version: '' }, { ...good, labour_cost: '5' }]) expect(parseMlResponse(bad).ok).toBe(false);
  });
  it('never lets the parts exceed the total (other is clamped to >= 0)', () => {
    const r = parseMlResponse({ ...good, total_cost: 1_000_000 }); expect(r.ok && r.value.estimated_other_cost).toBe(0);
  });
});

describe('predict-cost: CORS', () => {
  const allowed = parseAllowedOrigins(' https://app.example.com , http://localhost:5173,, ');
  it('parses the allow-list', () => { expect(allowed).toEqual(['https://app.example.com', 'http://localhost:5173']); expect(parseAllowedOrigins(undefined)).toEqual([]); });
  it('echoes only allow-listed origins and never uses a wildcard', () => {
    expect(corsHeadersFor('https://app.example.com', allowed)['Access-Control-Allow-Origin']).toBe('https://app.example.com');
    expect(corsHeadersFor('https://evil.example', allowed)['Access-Control-Allow-Origin']).toBeUndefined();
    expect(JSON.stringify(corsHeadersFor('https://app.example.com', allowed))).not.toContain('"*"');
  });
  it('blocks a browser origin that is not allowed, but lets server-to-server calls (no Origin) reach the JWT check', () => {
    expect(isOriginAllowed('https://evil.example', allowed)).toBe(false);
    expect(isOriginAllowed(null, allowed)).toBe(true);
    expect(isOriginAllowed('https://app.example.com', [])).toBe(false);   // empty allow-list = nothing allowed
  });
});
