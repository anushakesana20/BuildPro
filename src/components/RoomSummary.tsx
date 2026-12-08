import type { FloorPlanData, ProjectRequirements } from '@/types';
import { Check, X } from 'lucide-react';

const CIRCULATION = new Set(['staircase', 'corridor']);
const LABEL: Record<string, string> = { bedroom: 'Bedrooms', bathroom: 'Bathrooms' };

/** Per-floor room list with counts, and a building-wide check of generated rooms vs the user's selection. */
export default function RoomSummary({ floorPlans, currentFloor, requirements }: {
  floorPlans: FloorPlanData[]; currentFloor: number; requirements: ProjectRequirements;
}) {
  const plan = floorPlans[currentFloor];
  const countIn = (rooms: FloorPlanData['rooms'], t: string) => rooms.filter(r => r.type === t).length;
  const all = floorPlans.flatMap(p => p.rooms);

  const floorTypes = [...new Set(plan.rooms.filter(r => !CIRCULATION.has(r.type)).map(r => r.type))];
  const labelOf = (t: string) => LABEL[t] ?? requirements.rooms.find(r => r.type === t)?.label ?? t;

  const checks: { label: string; want: number; got: number }[] = [
    { label: 'Bedrooms', want: requirements.bedrooms, got: countIn(all, 'bedroom') },
    { label: 'Bathrooms', want: requirements.bathrooms, got: countIn(all, 'bathroom') },
    ...requirements.rooms.map(r => ({ label: r.label, want: r.selected ? 1 : 0, got: countIn(all, r.type) })),
  ].filter(c => c.want > 0 || c.got > 0);
  const circulation = plan.rooms.filter(r => CIRCULATION.has(r.type)).map(r => r.name);

  return (
    <div className="bg-white rounded-xl border border-stone-200 p-4" data-testid="room-summary">
      <h3 className="font-semibold text-stone-900 mb-2">Rooms on this floor ({plan.rooms.filter(r => !CIRCULATION.has(r.type)).length})</h3>
      <ul className="text-sm text-stone-700 space-y-0.5 mb-2">
        {floorTypes.map(t => (
          <li key={t} className="flex justify-between"><span>{labelOf(t)}</span><span className="font-medium">{countIn(plan.rooms, t)}</span></li>
        ))}
      </ul>
      {circulation.length > 0 && <p className="text-xs text-stone-500 mb-3">Circulation (not counted as rooms): {circulation.join(', ')}</p>}
      <h4 className="text-xs font-semibold text-stone-500 uppercase tracking-wide mb-1">Whole building vs your selection</h4>
      <ul className="text-sm space-y-0.5">
        {checks.map(c => (
          <li key={c.label} className="flex items-center justify-between">
            <span className="text-stone-700">{c.label}</span>
            <span className={`flex items-center gap-1 font-medium ${c.want === c.got ? 'text-green-700' : 'text-red-700'}`}>
              {c.got} / {c.want}{c.want === c.got ? <Check className="w-3.5 h-3.5" /> : <X className="w-3.5 h-3.5" />}
            </span>
          </li>
        ))}
      </ul>
    </div>
  );
}
