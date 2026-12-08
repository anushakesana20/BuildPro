import { useEffect, useState } from 'react';
import { Link } from 'react-router-dom';
import { FolderOpen, Ruler, Package, HardHat, Calculator, Clock, AlertCircle } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { describeDbError } from '@/lib/errors';
import { formatNumber } from '@/utils/costEngine';
import type { ProjectUpdate } from '@/types';

interface Row { id: string; name: string; house_type: string; floors: number; builtup_area_sqft: number; status: string; updated_at: string }

export default function Dashboard() {
  const { user, profile } = useAuth();
  const [projects, setProjects] = useState<Row[] | null>(null);
  const [activity, setActivity] = useState<ProjectUpdate[]>([]);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    let cancelled = false;
    (async () => {
      const p = await supabase.from('projects').select('id,name,house_type,floors,builtup_area_sqft,status,updated_at').order('updated_at', { ascending: false }).limit(50);
      if (cancelled) return;
      if (p.error) { setError(describeDbError(p.error, 'load your projects')); setProjects([]); return; }
      setProjects((p.data ?? []) as Row[]);
      // history is optional: it needs the project_updates migration
      const a = await supabase.from('project_updates').select('*').order('created_at', { ascending: false }).limit(8);
      if (!cancelled && !a.error) setActivity((a.data ?? []) as ProjectUpdate[]);
    })();
    return () => { cancelled = true; };
  }, []);

  const name = profile?.full_name || (user?.user_metadata?.name as string) || user?.email?.split('@')[0] || 'there';
  const byStatus = (projects ?? []).reduce<Record<string, number>>((m, p) => ({ ...m, [p.status]: (m[p.status] ?? 0) + 1 }), {});
  const nameOf = (id: string) => projects?.find(p => p.id === id)?.name ?? 'a project';
  const tile = 'bg-white rounded-xl border border-stone-200 p-5';

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10 space-y-8">
      <div>
        <h1 className="text-3xl font-bold text-stone-900">Welcome back, {name}</h1>
        <p className="text-stone-600 mt-1">Your construction planning workspace.</p>
      </div>
      {error && <div role="alert" className="flex items-start gap-2 rounded-lg border border-red-200 bg-red-50 p-3 text-sm text-red-700"><AlertCircle className="w-4 h-4 mt-0.5" />{error}</div>}

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className={tile}><div className="text-sm text-stone-500">Saved projects</div><div className="text-3xl font-bold text-stone-900 mt-1">{projects === null ? '…' : projects.length}</div></div>
        <div className={tile}><div className="text-sm text-stone-500">Planning</div><div className="text-3xl font-bold text-stone-900 mt-1">{projects === null ? '…' : byStatus.planning ?? 0}</div></div>
        <div className={tile}><div className="text-sm text-stone-500">Estimated</div><div className="text-3xl font-bold text-stone-900 mt-1">{projects === null ? '…' : byStatus.estimated ?? 0}</div></div>
        <div className={tile}><div className="text-sm text-stone-500">In progress / done</div><div className="text-3xl font-bold text-stone-900 mt-1">{projects === null ? '…' : (byStatus.in_progress ?? 0) + (byStatus.completed ?? 0)}</div></div>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-4 gap-4">
        {[
          { to: '/plan', icon: Ruler, label: 'Start a new plan', sub: 'Plot, house type, rooms' },
          { to: '/projects', icon: FolderOpen, label: 'My Projects', sub: 'Reopen, update or delete' },
          { to: '/materials', icon: Package, label: 'Material rates', sub: 'Rates with source and date' },
          { to: '/labour', icon: HardHat, label: 'Labour directory', sub: 'Verified and sample listings' },
        ].map(a => (
          <Link key={a.to} to={a.to} className={`${tile} hover:border-amber-300 hover:shadow transition`}>
            <a.icon className="w-6 h-6 text-amber-600" /><div className="font-semibold text-stone-900 mt-2">{a.label}</div><div className="text-sm text-stone-500">{a.sub}</div>
          </Link>
        ))}
      </div>

      <div className="grid lg:grid-cols-3 gap-6">
        <section className="lg:col-span-2 bg-white rounded-xl border border-stone-200">
          <div className="px-5 py-4 border-b border-stone-200 flex items-center justify-between">
            <h2 className="font-semibold text-stone-900">Recent projects</h2><Link to="/projects" className="text-sm text-amber-600 hover:text-amber-700">View all</Link>
          </div>
          {projects === null ? <p className="p-5 text-stone-500">Loading…</p> : projects.length === 0 ? (
            <div className="p-8 text-center"><Calculator className="w-8 h-8 text-stone-300 mx-auto" /><p className="mt-2 text-stone-600">You have no saved projects yet.</p><Link to="/plan" className="inline-block mt-3 bg-amber-600 hover:bg-amber-700 text-white px-4 py-2 rounded-lg text-sm font-medium">Plan your first house</Link></div>
          ) : (
            <ul className="divide-y divide-stone-100">
              {projects.slice(0, 5).map(p => (
                <li key={p.id} className="px-5 py-3 flex items-center justify-between gap-3">
                  <div className="min-w-0"><div className="font-medium text-stone-900 truncate">{p.name}</div><div className="text-sm text-stone-500">{p.house_type} · {p.floors} floor{p.floors > 1 ? 's' : ''} · {formatNumber(Math.round(p.builtup_area_sqft))} sq ft</div></div>
                  <span className="text-xs bg-stone-100 text-stone-600 px-2 py-1 rounded-full shrink-0">{p.status.replace('_', ' ')}</span>
                </li>
              ))}
            </ul>
          )}
        </section>
        <section className="bg-white rounded-xl border border-stone-200">
          <div className="px-5 py-4 border-b border-stone-200"><h2 className="font-semibold text-stone-900">Recent activity</h2></div>
          {activity.length === 0 ? <p className="p-5 text-sm text-stone-500">No activity recorded yet.</p> : (
            <ul className="divide-y divide-stone-100">
              {activity.map(a => (
                <li key={a.id} className="px-5 py-3 text-sm"><div className="text-stone-800">{a.message || a.kind}</div><div className="text-xs text-stone-500 flex items-center gap-1 mt-0.5"><Clock className="w-3 h-3" />{nameOf(a.project_id)} · {new Date(a.created_at).toLocaleString()}</div></li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}
