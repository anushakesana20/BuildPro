import { useMemo, useState } from 'react';
import type { FloorPlanData } from '@/types';
import { renderHouseViews } from '@/utils/render/houseViews';

/**
 * Architectural views (perspective, front, right, rear, left, top) of the CURRENT generated plan. They are rendered from the same
 * geometry as the 2D plan and the 3D model, so they always match the project. Generated illustrations, not photographs.
 */
export default function HouseViewsPanel({ floorPlans, houseType }: { floorPlans: FloorPlanData[]; houseType: string }) {
  const views = useMemo(() => renderHouseViews(floorPlans, houseType), [floorPlans, houseType]);
  const [active, setActive] = useState(0);
  if (!views.length) return null;
  const v = views[Math.min(active, views.length - 1)];
  return (
    <section className="mt-6 bg-white border border-stone-200 rounded-xl overflow-hidden" aria-label="Architectural views of your plan">
      <div className="px-4 py-3 border-b border-stone-200 flex flex-wrap items-center gap-2 justify-between">
        <div>
          <h3 className="font-semibold text-stone-900">Architectural views of your plan</h3>
          <p className="text-xs text-stone-500">Drawn from the same room, door and window geometry as your 2D plan. Front faces the road.</p>
        </div>
        <div className="flex flex-wrap gap-1" role="tablist">
          {views.map((x, i) => (
            <button key={x.id} type="button" role="tab" aria-selected={i === active} onClick={() => setActive(i)}
              className={`text-xs px-3 py-1 rounded-full border ${i === active ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-stone-600 border-stone-300 hover:border-amber-400'}`}>
              {x.label}
            </button>
          ))}
        </div>
      </div>
      <div className="p-3 bg-sky-50 flex justify-center overflow-x-auto">
        {/* the SVG is produced by our own renderer from numbers and escaped text only */}
        <div className="max-w-full [&>svg]:max-w-full [&>svg]:h-auto" dangerouslySetInnerHTML={{ __html: v.svg }} />
      </div>
    </section>
  );
}
