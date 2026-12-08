import { useEffect, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchGovReferenceRates } from '@/lib/db';
import type { GovReferenceRate } from '@/types';

export interface GovRatesState {
  rows: GovReferenceRate[];
  /** where the rows came from: the database table, or the copy bundled with the app (used when the table is missing, empty or unreachable) */
  origin: 'database' | 'bundled' | 'loading';
  notice: string | null;
}

/** Government reference rates: database first, bundled copy of the same PDF extraction as a fallback. Read-only. */
export function useGovReferenceRates(): GovRatesState {
  const [state, setState] = useState<GovRatesState>({ rows: [], origin: 'loading', notice: null });
  useEffect(() => {
    let cancelled = false;
    (async () => {
      let notice: string | null = null;
      try {
        const rows = await fetchGovReferenceRates(supabase);
        if (rows.length > 0) { if (!cancelled) setState({ rows, origin: 'database', notice: null }); return; }
        notice = 'The government rate table is empty in the database; showing the copy bundled with the app.';
      } catch {
        notice = 'The government rate table could not be loaded from the database (it may not be set up yet); showing the copy bundled with the app.';
      }
      const { GOV_REFERENCE_RATES } = await import('@/data/govReferenceRates.generated');
      if (!cancelled) setState({ rows: GOV_REFERENCE_RATES, origin: 'bundled', notice });
    })();
    return () => { cancelled = true; };
  }, []);
  return state;
}
