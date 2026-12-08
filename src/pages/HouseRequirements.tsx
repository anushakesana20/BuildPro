import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProject } from '@/context/ProjectContext';
import { ROOM_TYPES, VASTU_GUIDELINES } from '@/data/constants';
import { ArrowRight, ArrowLeft, Sparkles, Info, Loader2, AlertTriangle } from 'lucide-react';
import type { ProjectRequirements, RoomRequirement } from '@/types';

export default function HouseRequirements() {
  const { requirements, setRequirements, generatePlans, plot, houseType } = useProject();
  const navigate = useNavigate();

  const [localReqs, setLocalReqs] = useState<ProjectRequirements>(requirements);
  const [generating, setGenerating] = useState(false);
  const [problem, setProblem] = useState<{ message: string; suggestions: string[] } | null>(null);

  const toggleRoom = (type: string) => {
    const updated = localReqs.rooms.map(r =>
      r.type === type ? { ...r, selected: !r.selected } : r
    );
    setLocalReqs({ ...localReqs, rooms: updated });
  };

  const updateDimension = (type: string, field: 'preferredWidth' | 'preferredLength', value: number) => {
    const updated = localReqs.rooms.map(r =>
      r.type === type ? { ...r, [field]: value } : r
    );
    setLocalReqs({ ...localReqs, rooms: updated });
  };

  const handleNext = async () => {
    setProblem(null);
    if (!(localReqs.bedrooms >= 1)) { setProblem({ message: 'Select at least one bedroom.', suggestions: [] }); return; }
    if (!(localReqs.bathrooms >= 1)) { setProblem({ message: 'Select at least one bathroom.', suggestions: [] }); return; }
    setGenerating(true);
    // pass the values currently shown on this form (not possibly stale context state)
    setRequirements(localReqs);
    const outcome = await generatePlans({ requirements: localReqs });
    setGenerating(false);
    if (outcome.ok) { navigate('/plan/floor-plan'); return; }
    // not placeable (or failed): stay here so the selections can be changed, with the real reason
    setProblem({
      message: outcome.message ?? 'The floor plan could not be generated.',
      suggestions: [
        'Reduce the number of optional rooms, bedrooms or bathrooms.',
        'Increase the number of floors or the plot size.',
        'Choose a different house type.',
      ],
    });
  };

  return (
    <div className="max-w-5xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-6">
        <div className="text-sm text-amber-600 font-medium mb-1">Step 3</div>
        <h1 className="text-3xl font-bold text-stone-900">Customize Your Requirements</h1>
        <p className="text-stone-600 mt-1">Select rooms and preferences for your {plot.length_ft} × {plot.width_ft} ft plot.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-8">
        {/* Bedrooms & Bathrooms */}
        <div className="bg-white rounded-xl border border-stone-200 p-6">
          <h2 className="font-semibold text-stone-900 mb-4">Bedrooms & Bathrooms</h2>
          <div className="space-y-4">
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Bedrooms: {localReqs.bedrooms}</label>
              <div className="flex gap-2">
                {[1, 2, 3, 4, 5].map(n => (
                  <button
                    key={n}
                    aria-label={`${n} bedroom${n > 1 ? 's' : ''}`}
                    aria-pressed={localReqs.bedrooms === n}
                    onClick={() => setLocalReqs({ ...localReqs, bedrooms: n })}
                    className={`w-12 h-12 rounded-lg font-medium transition-colors ${
                      localReqs.bedrooms === n
                        ? 'bg-amber-600 text-white'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-2">Bathrooms: {localReqs.bathrooms}</label>
              <div className="flex gap-2">
                {[1, 2, 3, 4].map(n => (
                  <button
                    key={n}
                    aria-label={`${n} bathroom${n > 1 ? 's' : ''}`}
                    aria-pressed={localReqs.bathrooms === n}
                    onClick={() => setLocalReqs({ ...localReqs, bathrooms: n })}
                    className={`w-12 h-12 rounded-lg font-medium transition-colors ${
                      localReqs.bathrooms === n
                        ? 'bg-amber-600 text-white'
                        : 'bg-stone-100 text-stone-600 hover:bg-stone-200'
                    }`}
                  >
                    {n}{n === 4 ? '+' : ''}
                  </button>
                ))}
              </div>
            </div>
          </div>
        </div>

        {/* Vastu */}
        <div className="bg-white rounded-xl border border-stone-200 p-6">
          <div className="flex items-center justify-between mb-4">
            <div className="flex items-center gap-2">
              <Sparkles className="w-5 h-5 text-amber-600" />
              <h2 className="font-semibold text-stone-900">Vastu Preferences</h2>
            </div>
            <button
              onClick={() => setLocalReqs({ ...localReqs, vastu: !localReqs.vastu })}
              className={`relative w-12 h-6 rounded-full transition-colors ${localReqs.vastu ? 'bg-amber-600' : 'bg-stone-300'}`}
            >
              <span className={`absolute top-0.5 w-5 h-5 bg-white rounded-full transition-transform ${localReqs.vastu ? 'translate-x-6' : 'translate-x-0.5'}`} />
            </button>
          </div>
          {localReqs.vastu ? (
            <div className="space-y-2">
              {VASTU_GUIDELINES.map(v => (
                <div key={v.aspect} className="flex items-start gap-2 text-sm">
                  <span className="bg-amber-100 text-amber-700 text-xs font-medium px-2 py-0.5 rounded shrink-0">{v.direction}</span>
                  <span className="text-stone-600"><strong>{v.aspect}:</strong> {v.note}</span>
                </div>
              ))}
              <div className="mt-3 bg-amber-50 border border-amber-200 rounded-lg p-3 flex items-start gap-2">
                <Info className="w-4 h-4 text-amber-600 shrink-0 mt-0.5" />
                <p className="text-xs text-amber-700">
                  Vastu suggestions are informational and should be verified by a qualified professional.
                </p>
              </div>
            </div>
          ) : (
            <p className="text-sm text-stone-500">Enable Vastu preferences for traditional directional room placement guidelines.</p>
          )}
        </div>
      </div>

      {/* Rooms */}
      <div className="mt-6 bg-white rounded-xl border border-stone-200 p-6">
        <h2 className="font-semibold text-stone-900 mb-4">Select Additional Rooms</h2>
        <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-3">
          {localReqs.rooms.map(room => (
            <div key={room.type} className={`rounded-lg border p-3 transition-colors ${room.selected ? 'border-amber-300 bg-amber-50' : 'border-stone-200 bg-stone-50'}`}>
              <button onClick={() => toggleRoom(room.type)} className="flex items-center justify-between w-full">
                <span className="text-sm font-medium text-stone-700">{room.label}</span>
                <div className={`w-5 h-5 rounded border-2 flex items-center justify-center transition-colors ${room.selected ? 'bg-amber-600 border-amber-600' : 'border-stone-300'}`}>
                  {room.selected && <span className="text-white text-xs">✓</span>}
                </div>
              </button>
            </div>
          ))}
        </div>
      </div>

      <p className="mt-4 text-sm text-stone-600">
        {houseType} · {plot.floors} floor{plot.floors > 1 ? 's' : ''} · {localReqs.bedrooms} bedroom{localReqs.bedrooms > 1 ? 's' : ''} · {localReqs.bathrooms} bathroom{localReqs.bathrooms > 1 ? 's' : ''} ·{' '}
        {localReqs.rooms.filter(r => r.selected).map(r => r.label).join(', ') || 'no additional rooms'}
      </p>

      {problem && (
        <div role="alert" className="mt-4 bg-red-50 border border-red-200 rounded-lg p-4">
          <div className="flex items-center gap-2 text-red-800 font-medium text-sm"><AlertTriangle className="w-4 h-4" />Floor plan could not be generated</div>
          <p className="text-sm text-red-800 mt-1">{problem.message}</p>
          {problem.suggestions.length > 0 && <ul className="list-disc pl-5 mt-2 text-sm text-red-700">{problem.suggestions.map((t, i) => <li key={i}>{t}</li>)}</ul>}
        </div>
      )}

      <div className="mt-6 flex gap-3">
        <button
          onClick={() => { setRequirements(localReqs); navigate('/plan/house-type'); }}
          disabled={generating}
          className="px-6 py-3 rounded-lg border border-stone-300 text-stone-700 hover:bg-stone-50 flex items-center gap-2 disabled:opacity-60"
        >
          <ArrowLeft className="w-5 h-5" />Back
        </button>
        <button
          onClick={handleNext}
          disabled={generating}
          className="flex-1 bg-amber-600 hover:bg-amber-700 disabled:opacity-70 text-white font-medium py-3 rounded-lg transition-colors flex items-center justify-center gap-2"
        >
          {generating ? (<><Loader2 className="w-5 h-5 animate-spin" />Generating floor plan…</>) : (<>Generate Floor Plan<ArrowRight className="w-5 h-5" /></>)}
        </button>
      </div>
    </div>
  );
}
