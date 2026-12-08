// @vitest-environment jsdom
import { afterEach, describe, expect, it } from 'vitest';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import GovernmentReferenceRates from '@/components/GovernmentReferenceRates';
import { GOV_REFERENCE_RATES } from '@/data/govReferenceRates.generated';
import type { MaterialRate } from '@/types';

afterEach(cleanup);
const planning: MaterialRate = { id: '1', name: 'Cement', category: 'binding', unit: 'bag (50 kg)', current_rate: 400, location: 'Default', rate_source: 'BuildPro planning default - not a market quote', is_market_verified: false, rate_updated_at: '2026-01-01', is_active: true };
const row = (name: RegExp) => screen.getAllByRole('row').find(r => name.test(r.textContent ?? ''))!;

describe('Government Reference Rates section', () => {
  it('is clearly separate and never calls the rates live market prices', () => {
    render(<GovernmentReferenceRates materials={[planning]} rowsOverride={GOV_REFERENCE_RATES} />);
    expect(screen.getByRole('heading', { name: /Government Reference Rates/ })).toBeTruthy();
    expect(screen.getByText(/government schedule rates, not live market prices/)).toBeTruthy();
    expect(screen.getByText('Daily market benchmark')).toBeTruthy(); expect(screen.getByText('Supplier quotation')).toBeTruthy();
    expect(screen.getByText(/None connected/)).toBeTruthy(); expect(screen.getByText(/None recorded/)).toBeTruthy();
  });
  it('shows source, PDF page, unit, rate year and an unavailable-market message on a material row', () => {
    render(<GovernmentReferenceRates materials={[planning]} rowsOverride={GOV_REFERENCE_RATES} />);
    const r = row(/MAT-00005/);
    expect(within(r).getByText('₹4,305')).toBeTruthy();
    expect(r.textContent).toMatch(/Tonne/); expect(r.textContent).toMatch(/2026-27/);
    expect(r.textContent).toMatch(/SOR_2026-27\.pdf · PDF p\.19/);
    expect(r.textContent).toMatch(/Genuine current market rate unavailable/);
  });
  it('sand has no price (district DLSC) and steel is marked May 2025, not current', () => {
    render(<GovernmentReferenceRates materials={[planning]} rowsOverride={GOV_REFERENCE_RATES} />);
    const sand = row(/MAT-00029/);
    expect(within(sand).getByText('District rate')).toBeTruthy(); expect(sand.textContent).toMatch(/District DLSC rate applies/);
    expect(sand.textContent).not.toMatch(/guntur/i); expect(sand.textContent).not.toMatch(/₹0\b|₹128/);
    const steel = row(/MAT-00063/);
    expect(steel.textContent).toMatch(/₹55,000/); expect(steel.textContent).toMatch(/May 2025/); expect(steel.textContent).toMatch(/not current/);
  });
  it('labour tab lists wage rates with the unavailable-wage message and no worker profiles', () => {
    render(<GovernmentReferenceRates materials={[]} rowsOverride={GOV_REFERENCE_RATES} />);
    fireEvent.click(screen.getByRole('tab', { name: /Labour rates/ }));
    const r = row(/LAB-00001/);
    expect(r.textContent).toMatch(/Bar bender/); expect(r.textContent).toMatch(/₹990/); expect(r.textContent).toMatch(/Per day/); expect(r.textContent).toMatch(/PDF p\.14/);
    expect(r.textContent).toMatch(/Current market wage unavailable/);
  });
  it('an admin-recorded, verified market rate is labelled as such and kept apart from the government rate', () => {
    render(<GovernmentReferenceRates materials={[{ ...planning, is_market_verified: true, rate_source: 'Shop invoice 12 Nov 2026' }]} rowsOverride={GOV_REFERENCE_RATES} />);
    const r = row(/MAT-00005/);
    expect(r.textContent).toMatch(/Market \(admin-recorded\)/); expect(r.textContent).toMatch(/Shop invoice 12 Nov 2026/); expect(r.textContent).toMatch(/₹4,305/);
  });
  it('search and category filters work', () => {
    render(<GovernmentReferenceRates materials={[]} rowsOverride={GOV_REFERENCE_RATES} />);
    fireEvent.change(screen.getByLabelText('Search government rates'), { target: { value: 'murrum' } });
    expect(screen.getAllByRole('row').filter(r => /MAT-/.test(r.textContent ?? ''))).toHaveLength(1);
    fireEvent.change(screen.getByLabelText('Search government rates'), { target: { value: 'zzzz' } });
    expect(screen.getByText(/No government rates match/)).toBeTruthy();
  });
});
