import { describe, expect, it } from 'vitest';
import { GOV_REFERENCE_RATES as ROWS } from '@/data/govReferenceRates.generated';
import type { MaterialRate } from '@/types';
import { MARKET_UNAVAILABLE, LABOUR_MARKET_UNAVAILABLE, formatGovRate, marketStatusFor, rateStatus, sourceCitation } from '@/utils/govRates';

const by = (c: string) => ROWS.find(r => r.code === c)!;
const mat = (o: Partial<MaterialRate>): MaterialRate => ({ id: '1', name: 'Cement', category: 'binding', unit: 'bag (50 kg)', current_rate: 400, location: 'x', rate_source: 'BuildPro planning default - not a market quote', is_market_verified: false, rate_updated_at: '2026-01-01', is_active: true, ...o });

describe('government vs market rate handling', () => {
  it('market rate is unavailable when only a planning default exists (defaults are not market rates)', () => {
    expect(marketStatusFor(by('MAT-00005'), [mat({})])).toEqual({ available: false, text: MARKET_UNAVAILABLE });
    expect(marketStatusFor(by('MAT-00005'), [])).toEqual({ available: false, text: MARKET_UNAVAILABLE });
  });
  it('a market rate is shown only for an active, admin-verified row, with its own unit and source', () => {
    const v = marketStatusFor(by('MAT-00005'), [mat({ is_market_verified: true, rate_source: 'Shop invoice 12 Nov 2026' })]);
    expect(v.available).toBe(true); expect(v.text).toMatch(/400 per bag/); expect(v.source).toBe('Shop invoice 12 Nov 2026');
    expect(marketStatusFor(by('MAT-00005'), [mat({ is_market_verified: true, is_active: false })]).available).toBe(false);
  });
  it('the government rate is never substituted as a market rate; labour has its own unavailable message', () => {
    expect(marketStatusFor(by('MAT-00057'), [mat({ name: 'Murrum', is_market_verified: true })]).available).toBe(false);
    expect(marketStatusFor(by('LAB-00001'), [])).toEqual({ available: false, text: LABOUR_MARKET_UNAVAILABLE });
  });
  it('status/format: steel is dated, sand shows no number, normal rows show the rupee figure', () => {
    expect(rateStatus(by('MAT-00063')).label).toMatch(/May 2025.*not current/);
    expect(rateStatus(by('MAT-00027')).label).toMatch(/DLSC/);
    expect(formatGovRate(by('MAT-00027'))).toBe('District rate');
    expect(formatGovRate(by('MAT-00005'))).toBe('₹4,305');
    expect(sourceCitation(by('MAT-00005'))).toBe('A.P. Common SoR 2026-27 · SOR_2026-27.pdf · PDF p.19');
  });
});
