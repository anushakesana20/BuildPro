import { useEffect, useState } from 'react';
import { HOUSE_GALLERY } from '@/data/houseGallery.generated';

/**
 * Multi-angle gallery for a building type. Only views that exist in the generated manifest are shown; a view whose file fails to
 * load is dropped, and when nothing loads a plain placeholder is shown. Images are never stretched (object-contain).
 * The views are generated illustrations of ONE sample building per type (see public/images/houses/ATTRIBUTION.md).
 */
export default function HouseGallery({ typeName, compact = false }: { typeName: string; compact?: boolean }) {
  const entry = HOUSE_GALLERY[typeName];
  const all = entry?.views ?? [];
  const [failed, setFailed] = useState<string[]>([]);
  const views = all.filter(v => !failed.includes(v.id));
  const [active, setActive] = useState(0);
  useEffect(() => { setActive(0); setFailed([]); }, [typeName]);
  const current = views[Math.min(active, Math.max(0, views.length - 1))];

  if (!current) {
    return (
      <div className="h-full w-full flex items-center justify-center bg-stone-100 text-stone-500 text-sm" role="img" aria-label={`${typeName}: no image available`}>
        <span>{typeName} — preview not available</span>
      </div>
    );
  }
  return (
    <div className="h-full w-full flex flex-col bg-sky-50">
      <div className="relative flex-1 min-h-0 flex items-center justify-center overflow-hidden">
        <img
          key={current.src}
          src={current.src}
          alt={`${typeName} — ${current.label} view (generated illustration)`}
          className="max-h-full max-w-full object-contain"
          loading="lazy"
          onError={() => setFailed(f => (f.includes(current.id) ? f : [...f, current.id]))}
        />
        <span className="absolute top-1.5 right-2 text-[10px] bg-white/80 text-stone-600 rounded px-1.5 py-0.5">{current.label}</span>
      </div>
      {views.length > 1 && (
        <div className={`flex gap-1 px-1.5 ${compact ? 'py-1' : 'py-1.5'} bg-white/70 overflow-x-auto`} role="tablist" aria-label={`${typeName} views`}>
          {views.map((v, i) => (
            <button
              key={v.id}
              type="button"
              role="tab"
              aria-selected={i === active}
              onClick={e => { e.stopPropagation(); setActive(i); }}
              className={`text-[10px] px-2 py-0.5 rounded-full border whitespace-nowrap ${i === active ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-stone-600 border-stone-300 hover:border-amber-400'}`}
            >
              {v.label}
            </button>
          ))}
        </div>
      )}
    </div>
  );
}
