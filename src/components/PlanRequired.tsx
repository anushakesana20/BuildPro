import { useNavigate } from 'react-router-dom';
import { Loader2, AlertTriangle, RefreshCw } from 'lucide-react';
import { useProject } from '@/context/ProjectContext';
import { describeProgress } from '@/utils/floorplan/generationProtocol';

/**
 * Shown by pages that depend on a generated floor plan (plan, 3D, cost, materials) whenever there is
 * no plan that matches the current inputs. It never fabricates a plan: it explains the state and
 * offers the real actions (generate with the current inputs, or change the selections).
 */
export default function PlanRequired({ what = 'this page' }: { what?: string }) {
  const navigate = useNavigate();
  const { isGenerating, generationProgress, cancelGeneration, generationFailed, generationWarnings, floorPlans, plansUpToDate, generatePlans, plot, requirements } = useProject();
  void plansUpToDate;

  if (isGenerating) {
    return (
      <div role="status" className="max-w-3xl mx-auto px-4 py-20 text-center">
        <Loader2 className="w-10 h-10 text-amber-600 animate-spin mx-auto mb-4" />
        <h1 className="text-xl font-semibold text-stone-900">Generating your floor plan…</h1>
        <p className="text-stone-600 mt-1 text-sm">{describeProgress(generationProgress)}</p>
        <p className="text-stone-500 mt-1 text-xs">The page stays responsive while the layout is being worked out.</p>
        <button onClick={cancelGeneration} className="mt-4 bg-white border border-stone-300 text-stone-700 px-4 py-2 rounded-lg text-sm hover:bg-stone-50">Cancel</button>
      </div>
    );
  }

  if (generationFailed) {
    return (
      <div role="alert" className="max-w-3xl mx-auto px-4 py-12">
        <div className="bg-red-50 border border-red-200 rounded-xl p-6">
          <div className="flex items-center gap-2 mb-2 text-red-800 font-semibold"><AlertTriangle className="w-5 h-5" />Your selections cannot be placed on this plot</div>
          {generationWarnings.map((w, i) => (
            <div key={i} className="mb-3">
              <p className="text-sm text-red-800">{w.message}</p>
              {w.suggestions.length > 0 && (
                <ul className="list-disc pl-5 mt-2 text-sm text-red-700">{w.suggestions.map((s, j) => <li key={j}>{s}</li>)}</ul>
              )}
            </div>
          ))}
          <div className="flex gap-3 mt-4">
            <button onClick={() => navigate('/plan/requirements')} className="bg-amber-600 text-white px-4 py-2 rounded-lg text-sm hover:bg-amber-700">Change room selections</button>
            <button onClick={() => navigate('/plan/plot')} className="bg-white border border-stone-300 text-stone-700 px-4 py-2 rounded-lg text-sm hover:bg-stone-50">Change plot</button>
          </div>
        </div>
      </div>
    );
  }

  const stale = floorPlans.length > 0;
  return (
    <div className="max-w-3xl mx-auto px-4 py-16 text-center">
      <h1 className="text-2xl font-bold text-stone-900 mb-2">{stale ? 'Your inputs have changed' : 'No floor plan yet'}</h1>
      <p className="text-stone-600 mb-6">
        {stale
          ? `The floor plan no longer matches your plot or room selections, so ${what} is not shown. Regenerate the plan to continue.`
          : `Generate a floor plan from your plot (${plot.length_ft} × ${plot.width_ft} ft, ${plot.floors} floor${plot.floors > 1 ? 's' : ''}) and ${requirements.rooms.filter(r => r.selected).length} selected rooms to see ${what}.`}
      </p>
      <div className="flex justify-center gap-3">
        <button onClick={() => { void generatePlans(); }} className="inline-flex items-center gap-2 bg-amber-600 text-white px-6 py-3 rounded-lg hover:bg-amber-700">
          <RefreshCw className="w-4 h-4" />Generate Floor Plan
        </button>
        <button onClick={() => navigate('/plan/requirements')} className="bg-white border border-stone-300 text-stone-700 px-6 py-3 rounded-lg hover:bg-stone-50">Edit selections</button>
      </div>
    </div>
  );
}
