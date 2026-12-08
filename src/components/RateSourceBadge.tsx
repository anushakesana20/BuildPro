import type { RateInfo } from '@/types';

const LABEL: Record<RateInfo['kind'], { text: string; cls: string }> = {
  government_reference: { text: 'Government reference rate', cls: 'bg-sky-100 text-sky-800' },
  market_verified: { text: 'Market rate (admin-recorded)', cls: 'bg-green-100 text-green-800' },
  planning_default: { text: 'Planning default - not a market quote', cls: 'bg-stone-100 text-stone-700' },
};
const fmt = (iso: string | null) => (iso ? new Date(iso).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' }) : 'date not recorded');

/** Where a rate came from: type, source text, unit, location and effective date. Shown next to every rate used in an estimate. */
export default function RateSourceBadge({ info, problem }: { info?: RateInfo; problem?: string }) {
  if (!info) return <span role="alert" className="text-xs text-red-700">{problem ?? 'Rate unavailable.'}</span>;
  const l = LABEL[info.kind];
  return (
    <div className="text-xs text-stone-500 leading-snug">
      <span className={`inline-block font-medium px-2 py-0.5 rounded-full ${l.cls}`}>{l.text}</span>
      <div className="mt-0.5">per {info.unit} · {info.location} · effective {fmt(info.effectiveDate)}</div>
      <div className="text-stone-400">{info.source}</div>
    </div>
  );
}
