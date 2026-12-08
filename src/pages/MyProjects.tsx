import { useState, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { supabase } from '@/lib/supabase';
import { useAuth } from '@/context/AuthContext';
import { useProject } from '@/context/ProjectContext';
import { fetchFloorPlans } from '@/utils/projectPersistence';
import { describeDbError } from '@/lib/errors';
import { Building2, MapPin, Layers, Ruler, Trash2, Eye, Box, Calculator, Edit3, Plus, FolderOpen } from 'lucide-react';
import type { Project } from '@/types';

interface ProjectRow {
  id: string;
  name: string;
  plot_length_ft: number;
  plot_width_ft: number;
  plot_area_sqft: number;
  buildable_area_sqft: number;
  floors: number;
  house_type: string;
  builtup_area_sqft: number;
  requirements: any;
  vastu_enabled: boolean;
  style_preferences: any;
  status: string;
  created_at?: string;
  updated_at?: string;
  cost_estimate?: { total_cost: number } | null;
}

export default function MyProjects() {
  const { session } = useAuth();
  const { loadProject } = useProject();
  const navigate = useNavigate();
  const [projects, setProjects] = useState<ProjectRow[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  useEffect(() => {
    fetchProjects();
  }, []);

  const fetchProjects = async () => {
    setLoading(true);
    setError('');
    const { data, error } = await supabase
      .from('projects')
      .select(`
        *,
        cost_estimates(total_cost)
      `)
      .order('updated_at', { ascending: false });

    if (error) {
      setError('Failed to load projects. Please try again.');
    } else if (data) {
      const mapped: ProjectRow[] = data.map((p: any) => ({
        id: p.id,
        name: p.name,
        plot_length_ft: p.plot_length_ft,
        plot_width_ft: p.plot_width_ft,
        plot_area_sqft: p.plot_area_sqft,
        buildable_area_sqft: p.buildable_area_sqft,
        floors: p.floors,
        house_type: p.house_type,
        builtup_area_sqft: p.builtup_area_sqft,
        requirements: p.requirements,
        vastu_enabled: p.vastu_enabled,
        style_preferences: p.style_preferences,
        status: p.status,
        created_at: p.created_at,
        updated_at: p.updated_at,
        cost_estimate: p.cost_estimates?.[0] ? { total_cost: p.cost_estimates[0].total_cost } : null,
      }));
      setProjects(mapped);
    }
    setLoading(false);
  };

  const [opening, setOpening] = useState<string | null>(null);

  const handleOpen = async (p: ProjectRow, target = '/plan/floor-plan') => {
    setOpening(p.id ?? null);
    setError('');
    try {
      // the saved floor plans are fetched so the SAME plan can be restored (not just regenerated)
      const saved = p.id ? await fetchFloorPlans(supabase, p.id) : [];
      const projectData: Project = {
        id: p.id,
        name: p.name,
        plot_length_ft: p.plot_length_ft,
        plot_width_ft: p.plot_width_ft,
        plot_area_sqft: p.plot_area_sqft,
        buildable_area_sqft: p.buildable_area_sqft,
        floors: p.floors,
        house_type: p.house_type,
        builtup_area_sqft: p.builtup_area_sqft,
        requirements: p.requirements,
        vastu_enabled: p.vastu_enabled,
        style_preferences: p.style_preferences,
        status: p.status,
        floor_plans: saved,
      };
      await loadProject(projectData);
      navigate(target);
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Failed to open the project.');
    } finally {
      setOpening(null);
    }
  };

  const handleDelete = async (id: string) => {
    if (!confirm('Delete this project? This cannot be undone.')) return;
    setError('');
    // .select() returns the rows that were really deleted: Row Level Security silently deletes 0 rows (no error) for
    // projects that are not yours, so success must be confirmed by the returned row, never assumed.
    const { data, error } = await supabase.from('projects').delete().eq('id', id).select('id');
    if (error) {
      setError(describeDbError(error, 'delete the project'));
      return;
    }
    if (!data || data.length === 0) {
      setError('The project was not deleted. It may no longer exist, or you do not have permission to delete it.');
      return;
    }
    setProjects(prev => prev.filter(p => p.id !== id));
  };


  const formatDate = (dateStr?: string) => {
    if (!dateStr) return '';
    return new Date(dateStr).toLocaleDateString('en-IN', { day: 'numeric', month: 'short', year: 'numeric' });
  };

  if (loading) {
    return <div className="max-w-5xl mx-auto px-4 py-16 text-center text-stone-500">Loading your projects...</div>;
  }

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex items-center justify-between mb-6">
        <div>
          <h1 className="text-3xl font-bold text-stone-900">My Projects</h1>
          <p className="text-stone-600 mt-1">Your saved construction planning projects</p>
        </div>
        <button
          onClick={() => navigate('/plan')}
          className="flex items-center gap-2 bg-amber-600 text-white px-4 py-2 rounded-lg hover:bg-amber-700 transition-colors text-sm font-medium"
        >
          <Plus className="w-4 h-4" />
          New Project
        </button>
      </div>

      {error && (
        <div className="mb-4 bg-red-50 border border-red-200 rounded-lg p-3 text-sm text-red-700">{error}</div>
      )}

      {projects.length === 0 ? (
        <div className="text-center py-20 bg-white rounded-xl border border-stone-200">
          <FolderOpen className="w-16 h-16 text-stone-300 mx-auto mb-4" />
          <h2 className="text-xl font-semibold text-stone-900 mb-2">No Projects Yet</h2>
          <p className="text-stone-600 mb-6">Start planning a new house to see it here.</p>
          <button onClick={() => navigate('/plan')} className="bg-amber-600 text-white px-6 py-3 rounded-lg hover:bg-amber-700 transition-colors">
            Start Planning
          </button>
        </div>
      ) : (
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
          {projects.map(p => (
            <div key={p.id} className="bg-white rounded-xl border border-stone-200 overflow-hidden hover:shadow-md transition-shadow">
              <div className="h-32 bg-gradient-to-br from-stone-100 to-amber-50 flex items-center justify-center relative">
                <Building2 className="w-12 h-12 text-amber-300" />
                <span className="absolute top-2 right-2 text-xs bg-white/80 text-stone-600 px-2 py-1 rounded-full">
                  {formatDate(p.updated_at)}
                </span>
              </div>
              <div className="p-5">
                <h3 className="font-semibold text-stone-900 truncate">{p.name}</h3>
                <div className="mt-2 space-y-1 text-sm text-stone-600">
                  <div className="flex items-center gap-2">
                    <Ruler className="w-4 h-4 text-stone-400" />
                    {p.plot_length_ft} × {p.plot_width_ft} ft
                  </div>
                  <div className="flex items-center gap-2">
                    <Building2 className="w-4 h-4 text-stone-400" />
                    {p.house_type}
                  </div>
                  <div className="flex items-center gap-2">
                    <Layers className="w-4 h-4 text-stone-400" />
                    {p.floors} floor{p.floors > 1 ? 's' : ''} · {p.builtup_area_sqft?.toLocaleString()} sq ft
                  </div>
                  {p.cost_estimate && (
                    <div className="flex items-center gap-2 pt-1 border-t border-stone-100 mt-2">
                      <Calculator className="w-4 h-4 text-amber-600" />
                      <span className="font-medium text-amber-700">
                        {new Intl.NumberFormat('en-IN', { style: 'currency', currency: 'INR', maximumFractionDigits: 0 }).format(p.cost_estimate.total_cost)}
                      </span>
                    </div>
                  )}
                </div>
                <div className="mt-4 flex flex-wrap gap-2">
                  <button disabled={opening === p.id} onClick={() => handleOpen(p)} className="flex items-center gap-1 text-xs bg-amber-600 text-white px-3 py-1.5 rounded-lg hover:bg-amber-700 transition-colors">
                    <Eye className="w-3.5 h-3.5" /> Open
                  </button>
                  <button onClick={() => handleOpen(p, '/plan/floor-plan')} className="flex items-center gap-1 text-xs bg-white border border-stone-300 text-stone-600 px-3 py-1.5 rounded-lg hover:bg-stone-50">
                    <Edit3 className="w-3.5 h-3.5" /> 2D
                  </button>
                  <button onClick={() => handleOpen(p, '/plan/3d')} className="flex items-center gap-1 text-xs bg-white border border-stone-300 text-stone-600 px-3 py-1.5 rounded-lg hover:bg-stone-50">
                    <Box className="w-3.5 h-3.5" /> 3D
                  </button>
                  <button onClick={() => handleOpen(p, '/plan/cost')} className="flex items-center gap-1 text-xs bg-white border border-stone-300 text-stone-600 px-3 py-1.5 rounded-lg hover:bg-stone-50">
                    <Calculator className="w-3.5 h-3.5" /> Cost
                  </button>
                  <button onClick={() => handleDelete(p.id!)} className="flex items-center gap-1 text-xs bg-white border border-red-200 text-red-600 px-3 py-1.5 rounded-lg hover:bg-red-50 ml-auto">
                    <Trash2 className="w-3.5 h-3.5" />
                  </button>
                </div>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
