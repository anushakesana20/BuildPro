import { useMemo, useState } from 'react';
import { Landmark, Info, AlertTriangle, TrendingUp, FileText } from 'lucide-react';
import type { GovReferenceRate, MaterialRate } from '@/types';
import { useGovReferenceRates } from '@/hooks/useGovReferenceRates';
import { RATE_KINDS, formatGovRate, govCategories, marketStatusFor, rateStatus, sourceCitation } from '@/utils/govRates';

const tone = { neutral: 'bg-stone-100 text-stone-700', warn: 'bg-amber-100 text-amber-800', info: 'bg-blue-100 text-blue-800' } as const;

/**
 * "Government Reference Rates" section of Materials & Rates. Kept visibly separate from BuildPro's editable planning rates:
 * these are schedule rates from the A.P. Common SoR 2026-27, never live market prices. The "current market rate" column
 * says "unavailable" unless an administrator has recorded a real, sourced market rate.
 */
export default function GovernmentReferenceRates({ materials, rowsOverride }: { materials: MaterialRate[]; rowsOverride?: GovReferenceRate[] }) {
  const loaded = useGovReferenceRates();
  const rows = rowsOverride ?? loaded.rows;
  const origin = rowsOverride ? 'bundled' : loaded.origin;
  const [kind, setKind] = useState<'material' | 'labour'>('material');
  const [category, setCategory] = useState('All');
  const [query, setQuery] = useState('');

  const cats = useMemo(() => govCategories(rows, kind), [rows, kind]);
  const shown = rows.filter(r => r.kind === kind && (category === 'All' || r.category === category) && (!query || `${r.name} ${r.code}`.toLowerCase().includes(query.toLowerCase())));
  const first = rows[0];

  return (
    <section aria-labelledby="gov-h" className="space-y-4">
      <div>
        <h2 id="gov-h" className="text-2xl font-bold text-stone-900 flex items-center gap-2"><Landmark className="w-6 h-6 text-amber-600" />Government Reference Rates</h2>
        <p className="text-stone-600 mt-1">
          Labour and material rates from the {first ? first.source_document : 'A.P. Common Schedule of Rates 2026-27'}{first?.effective_from ? `, effective ${new Date(first.effective_from).toLocaleDateString('en-IN', { day: 'numeric', month: 'long', year: 'numeric' })}` : ''}.
        </p>
      </div>

      <div className="grid gap-3 md:grid-cols-3" aria-label="Kinds of rate">
        <div className="rounded-xl border-2 border-amber-300 bg-amber-50 p-3 text-sm"><p className="font-semibold text-amber-900 flex items-center gap-1.5"><Landmark className="w-4 h-4" />{RATE_KINDS.government.label}</p><p className="text-stone-700 mt-1">{RATE_KINDS.government.text} <strong>This section.</strong></p></div>
        <div className="rounded-xl border border-stone-200 bg-white p-3 text-sm"><p className="font-semibold text-stone-800 flex items-center gap-1.5"><TrendingUp className="w-4 h-4" />{RATE_KINDS.market.label}</p><p className="text-stone-600 mt-1">{RATE_KINDS.market.text} <strong>None connected.</strong></p></div>
        <div className="rounded-xl border border-stone-200 bg-white p-3 text-sm"><p className="font-semibold text-stone-800 flex items-center gap-1.5"><FileText className="w-4 h-4" />{RATE_KINDS.quotation.label}</p><p className="text-stone-600 mt-1">{RATE_KINDS.quotation.text} <strong>None recorded.</strong></p></div>
      </div>

      <div className="rounded-xl p-4 bg-amber-50 border border-amber-200 flex items-start gap-3 text-sm text-stone-700">
        <Info className="w-5 h-5 text-amber-700 mt-0.5 shrink-0" />
        <p>
          These are <strong>government schedule rates, not live market prices</strong>. They are basic rates excluding GST, fixed for government works, and are not used in
          BuildPro’s cost estimate. Steel rates carry a <strong>May 2025</strong> price basis and are not current; <strong>sand</strong> follows the district-level DLSC rate, which this document does not give.
          The labour table prints no unit; it is read as per day (see each row’s notes).
        </p>
      </div>

      {loaded.notice && !rowsOverride && (
        <div role="status" className="flex items-start gap-2 rounded-lg border border-stone-200 bg-stone-50 p-3 text-sm text-stone-600"><AlertTriangle className="w-4 h-4 mt-0.5" />{loaded.notice}</div>
      )}

      <div className="flex flex-wrap gap-3 items-center">
        <div role="tablist" aria-label="Rate type" className="inline-flex rounded-lg border border-stone-300 overflow-hidden">
          {(['material', 'labour'] as const).map(k => (
            <button key={k} role="tab" aria-selected={kind === k} onClick={() => { setKind(k); setCategory('All'); }}
              className={`px-4 py-2 text-sm font-medium ${kind === k ? 'bg-amber-600 text-white' : 'bg-white text-stone-700 hover:bg-stone-50'}`}>
              {k === 'material' ? 'Material rates' : 'Labour rates'} ({rows.filter(r => r.kind === k).length})
            </button>
          ))}
        </div>
        <input aria-label="Search government rates" value={query} onChange={e => setQuery(e.target.value)} placeholder="Search item or code…" className="px-3 py-2 border border-stone-300 rounded-lg text-sm w-full sm:w-60" />
        <select aria-label="Filter government rates by category" value={category} onChange={e => setCategory(e.target.value)} className="px-3 py-2 border border-stone-300 rounded-lg text-sm">
          {cats.map(c => <option key={c}>{c}</option>)}
        </select>
      </div>

      <div className="bg-white rounded-xl border border-stone-200 overflow-hidden">
        <div className="overflow-x-auto">
          <table className="w-full text-sm" aria-label="Government reference rates">
            <thead><tr className="bg-stone-50 border-b border-stone-200 text-left text-stone-500">
              <th className="py-3 px-4">{kind === 'material' ? 'Material' : 'Category of worker'}</th><th className="py-3 px-4">Unit</th>
              <th className="py-3 px-4">Government reference rate (₹)</th><th className="py-3 px-4">Rate year</th><th className="py-3 px-4">Source</th><th className="py-3 px-4">Current market rate</th>
            </tr></thead>
            <tbody>
              {origin === 'loading' && <tr><td colSpan={6} className="py-8 text-center text-stone-500">Loading government rates…</td></tr>}
              {origin !== 'loading' && shown.length === 0 && <tr><td colSpan={6} className="py-8 text-center text-stone-500">No government rates match your filters.</td></tr>}
              {shown.map(r => {
                const st = rateStatus(r); const mk = marketStatusFor(r, materials);
                return (
                  <tr key={r.id} className="border-b border-stone-100 hover:bg-stone-50 align-top">
                    <td className="py-3 px-4"><div className="font-medium text-stone-800">{r.name}</div><div className="text-xs text-stone-400">{r.code}{r.serial ? ` · Sl. ${r.serial}` : ''} · {r.category}</div></td>
                    <td className="py-3 px-4 text-stone-600 whitespace-nowrap">{r.unit}</td>
                    <td className="py-3 px-4">
                      <div className="font-semibold text-stone-900">{formatGovRate(r)}</div>
                      <span className={`inline-block mt-1 text-[11px] font-medium px-2 py-0.5 rounded-full ${tone[st.tone]}`}>{st.label}</span>
                      {r.price_basis === 'dated_may_2025' && <div className="text-[11px] text-amber-700 mt-1">Price basis: May 2025</div>}
                      {r.rate_text && r.rate === null && <div className="text-[11px] text-stone-500 mt-1">Printed: {r.rate_text}</div>}
                    </td>
                    <td className="py-3 px-4 text-stone-600 whitespace-nowrap">{r.rate_year}</td>
                    <td className="py-3 px-4 text-stone-600 text-xs">
                      <div>{sourceCitation(r)}</div>
                      <details className="mt-1"><summary className="cursor-pointer text-amber-700">Notes</summary>
                        <ul className="mt-1 list-disc pl-4 space-y-1 text-stone-600">{[st.detail, ...r.notes].map((n, i) => <li key={i}>{n}</li>)}</ul>
                      </details>
                    </td>
                    <td className="py-3 px-4 text-xs max-w-[16rem]">
                      {mk.available
                        ? <div className="text-green-800"><span className="inline-block text-[11px] font-medium px-2 py-0.5 rounded-full bg-green-100 mr-1">Market (admin-recorded)</span>{mk.text}<div className="text-stone-500 mt-1">{mk.source}</div></div>
                        : <span className="text-stone-500">{mk.text}</span>}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </div>
      <p className="text-xs text-stone-500">
        Source: {first?.source_file ?? 'SOR_2026-27.pdf'} (page numbers are PDF pages). Labour rates: PDF pp.14-17; material rates: PDF pp.19-24. Data origin: {origin === 'database' ? 'database table gov_reference_rates' : origin === 'bundled' ? 'copy bundled with the app' : 'loading'}.
      </p>
    </section>
  );
}
