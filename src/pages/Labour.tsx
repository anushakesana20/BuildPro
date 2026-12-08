import { useState, useEffect, useMemo } from 'react';
import { Link, useLocation, useNavigate, useSearchParams } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { fetchLabourPublic } from '@/lib/db';
import { LABOUR_CATEGORIES, LABOUR_LOCATIONS } from '@/data/constants';
import { MapPin, Briefcase, Phone, Search, Wrench, Users, ArrowRight } from 'lucide-react';
import type { LabourPublic } from '@/types';
import { genuineStats, getAvatarColor, getInitials, isRealVerified, shortPreview, telHref } from '@/utils/labourProfile';

const PAGE_SIZE = 9;

/**
 * Labour Directory. Compact profile cards; clicking a card (or "View Profile") opens that worker's own page at /labour/:id.
 * Filters, sort and "load more" live in the URL, so Back from a profile returns to exactly the same list.
 */
export default function Labour() {
  const [workers, setWorkers] = useState<LabourPublic[]>([]);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [params, setParams] = useSearchParams();
  const navigate = useNavigate();
  const { search: urlSearch } = useLocation();

  const search = params.get('q') ?? '';
  const filterCategory = params.get('trade') ?? '';
  const filterLocation = params.get('loc') ?? '';
  const minRating = parseFloat(params.get('rating') ?? '0') || 0;
  const minExperience = parseInt(params.get('exp') ?? '0', 10) || 0;
  const filterAvailability = params.get('avail') ?? '';
  const sortBy = params.get('sort') ?? 'experience';
  const visibleCount = Math.max(PAGE_SIZE, parseInt(params.get('n') ?? '', 10) || PAGE_SIZE);

  const update = (patch: Record<string, string | null>, keepPage = false) =>
    setParams(prev => {
      const next = new URLSearchParams(prev);
      for (const [k, v] of Object.entries(patch)) { if (v) next.set(k, v); else next.delete(k); }
      if (!keepPage) next.delete('n');
      return next;
    }, { replace: true });

  const fetchWorkers = async () => {
    setLoading(true);
    setLoadError(null);
    try {
      setWorkers(await fetchLabourPublic(supabase));
    } catch (e) {
      setWorkers([]);
      setLoadError(e instanceof Error ? e.message : 'Could not load the labour directory.');
    }
    setLoading(false);
  };
  useEffect(() => { fetchWorkers(); }, []);

  const trades = useMemo(() => Array.from(new Set([...LABOUR_CATEGORIES, ...workers.map(w => w.category)])), [workers]);
  const locations = useMemo(() => Array.from(new Set([...LABOUR_LOCATIONS, ...workers.map(w => w.location).filter(Boolean)])), [workers]);
  // rating / jobs are only shown, filtered and sorted when real figures exist
  const hasGenuineRatings = useMemo(() => workers.some(w => genuineStats(w).rating !== null), [workers]);
  const hasGenuineJobs = useMemo(() => workers.some(w => genuineStats(w).completedJobs !== null), [workers]);

  const filtered = useMemo(() => {
    const q = search.trim().toLowerCase();
    const result = workers.filter((w) => {
      if (q && ![w.name, w.category, w.trade ?? '', w.location, w.description ?? ''].some(t => t.toLowerCase().includes(q))) return false;
      if (filterCategory && w.category !== filterCategory) return false;
      if (filterLocation && w.location !== filterLocation) return false;
      if (minRating > 0 && (genuineStats(w).rating ?? 0) < minRating) return false;
      if (w.experience < minExperience) return false;
      if (filterAvailability && (w.availability || 'Available') !== filterAvailability) return false;
      return true;
    }).sort((a, b) => {
      switch (sortBy) {
        case 'rating': return (genuineStats(b).rating ?? 0) - (genuineStats(a).rating ?? 0);
        case 'completed_jobs': return (genuineStats(b).completedJobs ?? 0) - (genuineStats(a).completedJobs ?? 0);
        case 'name': return a.name.localeCompare(b.name);
        default: return b.experience - a.experience;
      }
    });
    return result;
  }, [workers, search, filterCategory, filterLocation, minRating, minExperience, filterAvailability, sortBy]);

  const visible = filtered.slice(0, visibleCount);
  const hasMore = visibleCount < filtered.length;
  const activeFilterCount = [search, filterCategory, filterLocation, filterAvailability, minRating > 0 ? 'r' : '', minExperience > 0 ? 'e' : ''].filter(Boolean).length;
  const resetFilters = () => setParams(new URLSearchParams(), { replace: true });
  const open = (id: string) => navigate(`/labour/${id}${urlSearch}`);

  const sorts = [
    { id: 'experience', label: 'Most Experienced' },
    ...(hasGenuineRatings ? [{ id: 'rating', label: 'Top Rated' }] : []),
    ...(hasGenuineJobs ? [{ id: 'completed_jobs', label: 'Most Jobs' }] : []),
    { id: 'name', label: 'Name (A-Z)' },
  ];
  const selectCls = 'w-full px-3 py-2 border border-stone-300 rounded-lg text-sm focus:ring-2 focus:ring-amber-500 outline-none';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-6">
        <h1 className="text-3xl font-bold text-stone-900">Labour Directory</h1>
        <p className="text-stone-600 mt-1">Browse skilled tradespeople — masons, carpenters, electricians, plumbers, painters and more.</p>
      </div>

      {loadError && (
        <div role="alert" className="mb-6 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700">
          {loadError} <button onClick={fetchWorkers} className="underline">Try again</button>
        </div>
      )}

      <div className="relative mb-4">
        <Search className="absolute left-3 top-1/2 -translate-y-1/2 w-5 h-5 text-stone-400" />
        <input type="text" value={search} aria-label="Search workers" onChange={(e) => update({ q: e.target.value })}
          placeholder="Search by name, skill, or city..." className="w-full pl-11 pr-4 py-3 border border-stone-300 rounded-xl text-sm focus:ring-2 focus:ring-amber-500 outline-none" />
      </div>

      <div className="bg-white rounded-xl border border-stone-200 p-4 mb-6">
        <div className="flex items-center justify-between mb-3">
          <div className="flex items-center gap-2 text-stone-600">
            <Wrench className="w-4 h-4" />
            <span className="text-sm font-medium">Filters {activeFilterCount > 0 && `(${activeFilterCount})`}</span>
          </div>
          {activeFilterCount > 0 && <button onClick={resetFilters} className="text-xs text-amber-600 hover:text-amber-700 font-medium">Clear all</button>}
        </div>
        <div className={`grid sm:grid-cols-2 gap-3 ${hasGenuineRatings ? 'lg:grid-cols-5' : 'lg:grid-cols-4'}`}>
          <div>
            <label htmlFor="f-loc" className="text-xs text-stone-500 mb-1 block">Location</label>
            <select id="f-loc" value={filterLocation} onChange={(e) => update({ loc: e.target.value })} className={selectCls}>
              <option value="">All Locations</option>
              {locations.map((l) => <option key={l} value={l}>{l}</option>)}
            </select>
          </div>
          <div>
            <label htmlFor="f-trade" className="text-xs text-stone-500 mb-1 block">Trade / Skill</label>
            <select id="f-trade" value={filterCategory} onChange={(e) => update({ trade: e.target.value })} className={selectCls}>
              <option value="">All Trades</option>
              {trades.map((c) => <option key={c} value={c}>{c}</option>)}
            </select>
          </div>
          {hasGenuineRatings && (
            <div>
              <label htmlFor="f-rating" className="text-xs text-stone-500 mb-1 block">Min Rating</label>
              <select id="f-rating" value={minRating} onChange={(e) => update({ rating: e.target.value === '0' ? null : e.target.value })} className={selectCls}>
                <option value={0}>Any</option><option value={3.5}>3.5+</option><option value={4}>4.0+</option><option value={4.5}>4.5+</option>
              </select>
            </div>
          )}
          <div>
            <label htmlFor="f-exp" className="text-xs text-stone-500 mb-1 block">Min Experience</label>
            <select id="f-exp" value={minExperience} onChange={(e) => update({ exp: e.target.value === '0' ? null : e.target.value })} className={selectCls}>
              <option value={0}>Any</option><option value={3}>3+ years</option><option value={5}>5+ years</option><option value={8}>8+ years</option><option value={10}>10+ years</option>
            </select>
          </div>
          <div>
            <label htmlFor="f-avail" className="text-xs text-stone-500 mb-1 block">Availability</label>
            <select id="f-avail" value={filterAvailability} onChange={(e) => update({ avail: e.target.value })} className={selectCls}>
              <option value="">Any</option><option value="Available">Available</option><option value="Busy">Busy</option>
            </select>
          </div>
        </div>
        <div className="flex flex-wrap items-center gap-2 mt-3 pt-3 border-t border-stone-100">
          <span className="text-xs text-stone-500 font-medium">Sort by:</span>
          {sorts.map((opt) => (
            <button key={opt.id} onClick={() => update({ sort: opt.id === 'experience' ? null : opt.id }, true)} aria-pressed={sortBy === opt.id}
              className={`px-3 py-1 rounded-lg text-xs font-medium transition-colors ${sortBy === opt.id ? 'bg-amber-600 text-white' : 'bg-stone-100 text-stone-600 hover:bg-stone-200'}`}>
              {opt.label}
            </button>
          ))}
        </div>
      </div>

      <div className="flex items-center gap-2 mb-4 text-sm text-stone-500" aria-live="polite">
        <Users className="w-4 h-4" />
        <span>{filtered.length} worker{filtered.length !== 1 ? 's' : ''} found</span>
        {filterLocation && <span className="text-stone-400">·</span>}
        {filterLocation && <span className="font-medium text-stone-700">{filterLocation}</span>}
      </div>

      {loading ? (
        <div className="text-center py-16">
          <div className="inline-block w-8 h-8 border-2 border-amber-600 border-t-transparent rounded-full animate-spin mb-3" />
          <p className="text-stone-500">Loading workers...</p>
        </div>
      ) : filtered.length === 0 ? (
        <div className="text-center py-16">
          <p className="text-stone-500 mb-3">No workers match your filters.</p>
          {activeFilterCount > 0 && <button onClick={resetFilters} className="text-amber-600 hover:text-amber-700 font-medium text-sm">Clear filters</button>}
        </div>
      ) : (
        <>
          <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-5">
            {visible.map((worker) => {
              const preview = shortPreview(worker);
              const available = (worker.availability || 'Available') === 'Available';
              return (
                <article key={worker.id} data-testid="worker-card" onClick={() => open(worker.id)}
                  className="bg-white rounded-xl border border-stone-200 overflow-hidden hover:shadow-lg hover:border-amber-300 transition-all duration-200 cursor-pointer flex flex-col">
                  <div className="relative h-24 flex items-center justify-center bg-gradient-to-br from-stone-50 to-stone-100">
                    <div className={`w-16 h-16 rounded-full flex items-center justify-center text-xl font-bold ${getAvatarColor(worker.name)}`}>{getInitials(worker.name)}</div>
                    <span className={`absolute top-3 right-3 px-2.5 py-1 rounded-full text-xs font-medium ${available ? 'bg-green-100 text-green-700' : 'bg-orange-100 text-orange-700'}`}>
                      {worker.availability || 'Available'}
                    </span>
                  </div>
                  <div className="p-4 flex flex-col flex-1">
                    <h2 className="font-semibold text-stone-900 text-lg leading-tight">
                      <Link to={`/labour/${worker.id}${urlSearch}`} onClick={(e) => e.stopPropagation()} className="hover:text-amber-700 focus:outline-none focus:underline">{worker.name}</Link>
                    </h2>
                    <p className="text-sm text-amber-700 font-medium mt-0.5">{worker.trade || worker.category}</p>
                    {isRealVerified(worker)
                      ? <span className="inline-block mt-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-green-600 text-white">Verified worker</span>
                      : <span className="inline-block mt-1.5 text-[11px] font-medium px-2 py-0.5 rounded-full bg-stone-200 text-stone-700">Sample profile: not a real worker</span>}
                    <div className="flex flex-wrap gap-x-4 gap-y-1 mt-2 text-sm text-stone-500">
                      {worker.location && <span className="flex items-center gap-1"><MapPin className="w-3.5 h-3.5" />{worker.location}</span>}
                      <span className="flex items-center gap-1"><Briefcase className="w-3.5 h-3.5" />{worker.experience} yr{worker.experience === 1 ? '' : 's'} experience</span>
                    </div>
                    {isRealVerified(worker) && telHref(worker.contact) && <a href={telHref(worker.contact) as string} onClick={(e) => e.stopPropagation()} className="inline-flex items-center gap-1.5 mt-2 text-sm text-green-700 hover:underline"><Phone className="w-3.5 h-3.5" />{worker.contact}</a>}
                    {preview && <p className="text-sm text-stone-600 mt-3 line-clamp-3">{preview}</p>}
                    <div className="mt-auto pt-4">
                      <Link to={`/labour/${worker.id}${urlSearch}`} onClick={(e) => e.stopPropagation()}
                        className="inline-flex items-center gap-1.5 text-sm font-medium text-white bg-amber-600 hover:bg-amber-700 px-4 py-2 rounded-lg transition-colors">
                        View Profile <ArrowRight className="w-4 h-4" />
                      </Link>
                    </div>
                  </div>
                </article>
              );
            })}
          </div>
          {hasMore && (
            <div className="text-center mt-8">
              <button onClick={() => update({ n: String(visibleCount + PAGE_SIZE) }, true)}
                className="px-6 py-2.5 rounded-lg bg-white border border-stone-300 text-stone-700 font-medium text-sm hover:bg-stone-50 transition-colors">
                Load More ({filtered.length - visibleCount} remaining)
              </button>
            </div>
          )}
        </>
      )}
    </div>
  );
}
