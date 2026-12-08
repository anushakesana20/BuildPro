import type { GovReferenceRate, MaterialRate } from '@/types';

/** The three kinds of rate BuildPro can show. They are never mixed in one column and never labelled as one another. */
export const RATE_KINDS = {
  government: { label: 'Government reference rate', text: 'Schedule rate published by the A.P. Government (SoR 2026-27). Not a market price.' },
  market: { label: 'Daily market benchmark', text: 'A genuine, dated market price from a live feed or index.' },
  quotation: { label: 'Supplier quotation', text: 'A price quoted by a real supplier for your project.' },
} as const;

export const MARKET_UNAVAILABLE = 'Genuine current market rate unavailable — no live market feed, daily benchmark or supplier quotation is recorded in BuildPro.';
export const LABOUR_MARKET_UNAVAILABLE = 'Current market wage unavailable — no live wage benchmark or contractor quotation is recorded in BuildPro.';

export interface RateStatus { label: string; tone: 'neutral' | 'warn' | 'info'; detail: string }

/** How the rate in the document should be read. Never "live" or "current market". */
export function rateStatus(r: GovReferenceRate): RateStatus {
  switch (r.price_basis) {
    case 'district_dlsc':
      return { label: 'District DLSC rate applies', tone: 'warn', detail: 'The SoR instructs using the rate fixed by the District Level Sand Committee for the district concerned. This document contains no district figure, so none is shown.' };
    case 'dated_may_2025':
      return { label: 'Dated: May 2025 basis — not current', tone: 'warn', detail: 'The SoR states this rate is "as per Monthly rate fixed by Sub-Committee, May 2025". Do not use it as a current steel price.' };
    case 'govt_fixed':
      return { label: 'Fixed by Government', tone: 'info', detail: 'The SoR states this rate is fixed by the Government.' };
    default:
      return { label: 'SoR basic rate', tone: 'neutral', detail: 'Basic rate (excluding GST) of the Common SoR 2026-27.' };
  }
}

/** Display text of the reference rate itself. Sand shows no number (the document's own figure is Rs.0 under the free-sand policy and must not be read as a price). */
export function formatGovRate(r: GovReferenceRate): string {
  if (r.rate === null) return 'District rate';
  return `₹${r.rate.toLocaleString('en-IN')}`;
}

/** Which stored BuildPro material row (by name) could carry a real market rate for a government item. Units may differ, so only the row's own unit is shown. */
export const GOV_TO_MARKET_NAME: Record<string, string> = {
  'MAT-00005': 'Cement',
  'MAT-00063': 'Steel (TMT)',
  'MAT-13794': 'Steel (TMT)',
  'MAT-00027': 'Sand',
  'MAT-00028': 'Sand',
  'MAT-00029': 'Sand',
};

export interface MarketStatus { available: boolean; text: string; source?: string; updatedAt?: string }

/**
 * A market rate is shown only when an administrator has recorded a real source for it (is_market_verified). BuildPro "planning defaults"
 * are not market rates and a government reference rate is never substituted for a missing market rate.
 */
export function marketStatusFor(r: GovReferenceRate, materials: MaterialRate[]): MarketStatus {
  if (r.kind === 'labour') return { available: false, text: LABOUR_MARKET_UNAVAILABLE };
  const name = GOV_TO_MARKET_NAME[r.code];
  const m = name ? materials.find(x => x.name === name && x.is_active && x.is_market_verified) : undefined;
  if (!m) return { available: false, text: MARKET_UNAVAILABLE };
  return { available: true, text: `₹${Number(m.current_rate).toLocaleString('en-IN')} per ${m.unit} (admin-recorded market rate)`, source: m.rate_source, updatedAt: m.rate_updated_at };
}

export function govCategories(rows: GovReferenceRate[], kind: GovReferenceRate['kind']): string[] {
  return ['All', ...Array.from(new Set(rows.filter(r => r.kind === kind).map(r => r.category))).sort()];
}

/** Compact citation, e.g. "A.P. Common SoR 2026-27 · SOR_2026-27.pdf · PDF p.19". */
export function sourceCitation(r: GovReferenceRate): string {
  return `A.P. Common SoR ${r.rate_year} · ${r.source_file} · PDF p.${r.pdf_page}`;
}
