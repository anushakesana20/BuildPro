import { useEffect, useMemo, useState } from 'react';
import { supabase } from '@/lib/supabase';
import { fetchMaterials } from '@/lib/db';
import { ratesFromMaterials, type RateSet } from '@/utils/costEngine';
import type { MaterialRate } from '@/types';

export interface MaterialRatesState {
  rows: MaterialRate[];
  rateSet: RateSet;
  loading: boolean;
  /** set when stored rates could not be loaded; callers then price nothing and must say so (there are no built-in fallback rates) */
  error: string | null;
  reload: () => void;
}

/** Loads the editable material rates once and resolves them for a location (location-specific rate beats the default). */
export function useMaterialRates(location?: string | null): MaterialRatesState {
  const [rows, setRows] = useState<MaterialRate[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [tick, setTick] = useState(0);

  useEffect(() => {
    let cancelled = false;
    setLoading(true);
    fetchMaterials(supabase)
      .then(r => { if (!cancelled) { setRows(r); setError(null); } })
      .catch(e => { if (!cancelled) { setRows([]); setError(e instanceof Error ? e.message : 'Could not load material rates.'); } })
      .finally(() => { if (!cancelled) setLoading(false); });
    return () => { cancelled = true; };
  }, [tick]);

  const rateSet = useMemo(() => ratesFromMaterials(rows, location), [rows, location]);
  return { rows, rateSet, loading, error, reload: () => setTick(t => t + 1) };
}
