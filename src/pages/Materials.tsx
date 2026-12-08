import { useMemo, useState } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { useProject } from '@/context/ProjectContext';
import { calculatePlanQuantities } from '@/utils/floorplan/quantities';
import { calculateMaterials, formatCurrency } from '@/utils/costEngine';
import { useMaterialRates } from '@/hooks/useMaterialRates';
import GovernmentReferenceRates from '@/components/GovernmentReferenceRates';
import { MARKET_UNAVAILABLE } from '@/utils/govRates';
import RateSourceBadge from '@/components/RateSourceBadge';
import { Calculator, Package, ArrowRight, AlertTriangle, ShieldCheck, Info } from 'lucide-react';

const fmtDate = (iso?: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'unknown');

export default function Materials() {
  const { project, plot, floorPlans, plansUpToDate } = useProject();
  const navigate = useNavigate();
  const { rows, rateSet, loading, error, reload } = useMaterialRates(plot?.location);
  const [locationFilter, setLocationFilter] = useState('All');
  const [query, setQuery] = useState('');
  const builtUpArea = project?.builtup_area_sqft || 0;

  const locations = useMemo(() => ['All', ...Array.from(new Set(rows.map(r => r.location))).sort()], [rows]);
  const shown = rows.filter(r => r.is_active && (locationFilter === 'All' || r.location === locationFilter) && (!query || `${r.name} ${r.category}`.toLowerCase().includes(query.toLowerCase())));

  // take-off for the current plan: quantities from the drawn geometry, rates exactly the ones in the table above (same function as the Cost Estimator)
  const takeoff = useMemo(() => calculateMaterials(builtUpArea, calculatePlanQuantities(floorPlans), rateSet), [builtUpArea, floorPlans, rateSet]);
  const totalCost = takeoff.reduce((s, m) => s + (m.cost ?? 0), 0);
  const unpriced = takeoff.filter(m => m.cost === null).map(m => m.name);
  const anyVerified = rows.some(r => r.is_active && r.is_market_verified);

  return (
    <div className="max-w-6xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-10">
      <header>
        <h1 className="text-3xl font-bold text-stone-900">Materials &amp; Rates</h1>
        <p className="text-stone-600 mt-1">Editable material rates with their source and last-updated date, and the material estimate for your plan.</p>
      </header>

      <section aria-labelledby="rates-h">
        <div className={`rounded-xl p-4 mb-4 flex items-start gap-3 ${anyVerified ? 'bg-green-50 border border-green-200' : 'bg-amber-50 border border-amber-200'}`}>
          {anyVerified ? <ShieldCheck className="w-5 h-5 text-green-700 mt-0.5" /> : <Info className="w-5 h-5 text-amber-700 mt-0.5" />}
          <p className="text-sm text-stone-700">
            These are <strong>not live market prices</strong>. Each rate shows where it comes from and when an administrator last changed it. Rates marked
            “Planning default” are BuildPro starting values; they are labelled “Market verified” only when an administrator recorded a real source.
          </p>
        </div>

        {error && (
          <div role="alert" className="mb-4 flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
            <AlertTriangle className="w-4 h-4 mt-0.5" /><div>{error} No substitute rates are used: affected costs show “Unavailable”. <button onClick={reload} className="underline">Try again</button></div>
          </div>
        )}

        <div className="flex flex-wrap gap-3 mb-3">
          <input aria-label="Search materials" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search material…" className="px-3 py-2 border border-stone-300 rounded-lg text-sm w-full sm:w-60" />
          <select aria-label="Filter by location" value={locationFilter} onChange={e => setLocationFilter(e.target.value)} className="px-3 py-2 border border-stone-300 rounded-lg text-sm">
            {locations.map(l => <option key={l}>{l}</option>)}
          </select>
        </div>

        <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
          <div className="overflow-x-auto">
            <table id="rates-h" className="w-full text-sm">
              <thead><tr className="bg-stone-50 border-b border-stone-200 text-left text-stone-500">
                <th className="py-3 px-4">Material</th><th className="py-3 px-4">Unit</th><th className="py-3 px-4">Rate (₹)</th><th className="py-3 px-4">Location</th><th className="py-3 px-4">Source</th><th className="py-3 px-4">Last updated</th>
              </tr></thead>
              <tbody>
                {loading && <tr><td colSpan={6} className="py-8 text-center text-stone-500">Loading rates…</td></tr>}
                {!loading && shown.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-stone-500">{rows.length === 0 ? 'No stored rates are available.' : 'No materials match your filters.'}</td></tr>}
                {shown.map(r => (
                  <tr key={r.id} className="border-b border-stone-100 hover:bg-stone-50 align-top">
                    <td className="py-3 px-4 font-medium text-stone-800">{r.name}</td>
                    <td className="py-3 px-4 text-stone-600">{r.unit}</td>
                    <td className="py-3 px-4 text-stone-800">{Number(r.current_rate).toLocaleString('en-IN')}</td>
                    <td className="py-3 px-4 text-stone-600">{r.location}</td>
                    <td className="py-3 px-4 text-stone-600">
                      <span className={`inline-block text-[11px] font-medium px-2 py-0.5 rounded-full mr-2 ${r.is_market_verified ? 'bg-green-100 text-green-800' : 'bg-stone-100 text-stone-600'}`}>{r.is_market_verified ? 'Market verified' : 'Planning default'}</span>
                      {r.rate_source}
                    </td>
                    <td className="py-3 px-4 text-stone-600 whitespace-nowrap">{fmtDate(r.rate_updated_at)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </div>
        <p className="text-xs text-stone-500 mt-2">Administrators can update rates under <Link to="/admin" className="underline">Admin → Materials</Link>.</p>
      </section>

      <GovernmentReferenceRates materials={rows} />

      <section aria-labelledby="takeoff-h">
        <h2 id="takeoff-h" className="text-2xl font-bold text-stone-900">Material estimate for your plan</h2>
        {!plansUpToDate ? (
          <div className="mt-3 bg-white rounded-xl border border-stone-200 p-8 text-center">
            <Package className="w-8 h-8 text-stone-300 mx-auto" />
            <p className="mt-2 text-stone-600">Generate a floor plan first. Quantities (bricks, paint, flooring, …) are calculated from the walls and rooms of your actual plan.</p>
            <Link to="/plan" className="inline-block mt-4 bg-amber-600 hover:bg-amber-700 text-white px-5 py-2.5 rounded-lg text-sm font-medium">Plan your house</Link>
          </div>
        ) : (
          <>
            <p className="text-stone-600 mt-1">{project?.name || 'Untitled'} · {builtUpArea.toLocaleString()} sq ft built-up area{rateSet.location ? ` · rates for ${rateSet.location}` : ''}</p>
            <p className="text-xs text-stone-500 mt-1">
              {rateSet.usedCount > 0
                ? `Using ${rateSet.usedCount} stored rate(s); oldest update ${fmtDate(rateSet.oldestUpdate)}; ${rateSet.verifiedCount} market-verified.`
                : 'No stored rates are loaded, so no costs can be calculated.'}
            </p>
            {rateSet.verifiedCount < rateSet.usedCount || rateSet.usedCount === 0 ? <p role="note" className="text-xs text-stone-600 mb-2">{MARKET_UNAVAILABLE} Rates marked “Planning default” are BuildPro starting values; government reference rates are not substituted.</p> : null}
            {unpriced.length > 0 && <p role="alert" className="text-xs text-red-700 mb-2">No usable rate for: {unpriced.join(', ')}. Add or fix them in Admin → Materials; nothing is substituted.</p>}
            <div className="bg-white rounded-xl border border-stone-200 overflow-hidden"><div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead><tr className="bg-stone-50 border-b border-stone-200 text-left text-stone-500"><th className="py-3 px-4">Material</th><th className="py-3 px-4">Unit</th><th className="py-3 px-4">Est. quantity</th><th className="py-3 px-4">Rate (₹)</th><th className="py-3 px-4">Rate source</th><th className="py-3 px-4 text-right">Cost (₹)</th></tr></thead>
                <tbody>
                  {takeoff.map(m => (
                    <tr key={m.name} className="border-b border-stone-100 hover:bg-stone-50 align-top">
                      <td className="py-3 px-4 font-medium text-stone-800">{m.name}</td>
                      <td className="py-3 px-4 text-stone-600">{m.unit}</td>
                      <td className="py-3 px-4 text-stone-600">{m.quantity.toLocaleString('en-IN')}</td>
                      <td className="py-3 px-4 text-stone-600">{m.rate === null ? '—' : m.rate.toLocaleString('en-IN')}</td>
                      <td className="py-3 px-4"><RateSourceBadge info={m.rateInfo} problem={m.rateProblem} /></td>
                      <td className="py-3 px-4 text-right font-medium text-stone-900">{m.cost === null ? 'Unavailable' : formatCurrency(m.cost)}</td>
                    </tr>
                  ))}
                </tbody>
                <tfoot><tr className="bg-stone-50 border-t-2 border-stone-300"><td colSpan={5} className="py-3 px-4 font-bold text-stone-700">Total material cost{unpriced.length ? ' (priced lines only)' : ''}</td><td className="py-3 px-4 text-right font-bold text-lg text-amber-700">{formatCurrency(totalCost)}</td></tr></tfoot>
              </table>
            </div></div>
            <div className="mt-6"><button onClick={() => navigate('/plan/cost')} className="flex items-center gap-2 bg-amber-600 text-white px-6 py-3 rounded-lg hover:bg-amber-700 transition-colors"><Calculator className="w-5 h-5" />View full cost estimate<ArrowRight className="w-4 h-4" /></button></div>
          </>
        )}
      </section>
    </div>
  );
}
