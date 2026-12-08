import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { ArrowLeft, ArrowRight, BedDouble, Building, Check, ChevronLeft, ChevronRight, ImageOff, Info, Maximize, X } from 'lucide-react';
import type { HouseType } from '@/types';
import HouseGallery from '@/components/HouseGallery';
import { photoCredit, photosForHouseType } from '@/data/housePhotos';

type Mode = 'photos' | 'plan';

/**
 * Gallery dialog for one building type.
 *  - "Photographs": genuine Pexels photographs (Bolt reference gallery UI). Photographs are numbered, never labelled front/rear/left/right,
 *    because they are not verified to show the same physical house. A photograph that fails to load is dropped.
 *  - "Plan-based views": generated illustrations of ONE sample building of this type (front/right/rear/left/top/perspective) — the
 *    same engine and geometry as the 2D plan and the 3D viewer. See public/images/houses/ATTRIBUTION.md.
 */
export default function HouseGalleryModal({ house, selected, onSelect, onClose }: {
  house: HouseType; selected: boolean; onSelect: (h: HouseType) => void; onClose: () => void;
}) {
  const allPhotos = useMemo(() => photosForHouseType(house.id), [house.id]);
  const [failed, setFailed] = useState<string[]>([]);
  const photos = allPhotos.filter(p => !failed.includes(p.url));
  const [index, setIndex] = useState(0);
  const [mode, setMode] = useState<Mode>(allPhotos.length ? 'photos' : 'plan');
  const closeRef = useRef<HTMLButtonElement>(null);
  const safeIndex = Math.min(index, Math.max(0, photos.length - 1));
  const photo = photos[safeIndex];
  const effectiveMode: Mode = mode === 'photos' && photos.length === 0 ? 'plan' : mode;

  const prev = useCallback(() => { if (photos.length > 1) setIndex(i => (Math.min(i, photos.length - 1) - 1 + photos.length) % photos.length); }, [photos.length]);
  const next = useCallback(() => { if (photos.length > 1) setIndex(i => (Math.min(i, photos.length - 1) + 1) % photos.length); }, [photos.length]);

  useEffect(() => { closeRef.current?.focus(); }, []);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      else if (effectiveMode === 'photos' && e.key === 'ArrowLeft') prev();
      else if (effectiveMode === 'photos' && e.key === 'ArrowRight') next();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, prev, next, effectiveMode]);

  const tab = (m: Mode, label: string, disabled = false) => (
    <button type="button" role="tab" aria-selected={effectiveMode === m} disabled={disabled} onClick={() => setMode(m)}
      className={`px-4 py-2 text-sm font-medium rounded-lg border transition-colors ${effectiveMode === m ? 'bg-amber-600 text-white border-amber-600' : disabled ? 'bg-stone-50 text-stone-300 border-stone-100 cursor-not-allowed' : 'bg-white text-stone-600 border-stone-200 hover:border-amber-300'}`}>
      {label}
    </button>
  );

  return (
    <div className="fixed inset-0 z-50 bg-black/80 backdrop-blur-sm flex items-center justify-center p-4" onClick={onClose}>
      <div role="dialog" aria-modal="true" aria-label={`${house.name} gallery`} className="bg-white rounded-2xl max-w-5xl w-full max-h-[92vh] overflow-hidden flex flex-col" onClick={e => e.stopPropagation()}>
        <div className="flex items-center justify-between px-6 py-4 border-b border-stone-200">
          <div>
            <h2 className="text-xl font-bold text-stone-900">{house.name}</h2>
            <p className="text-sm text-stone-500">{house.description}</p>
          </div>
          <button ref={closeRef} type="button" aria-label="Close gallery" onClick={onClose} className="p-2 rounded-lg hover:bg-stone-100"><X className="w-5 h-5 text-stone-600" /></button>
        </div>

        <div className="flex flex-col lg:flex-row flex-1 overflow-hidden">
          <div className="flex-1 min-w-0 flex flex-col">
            <div className="flex gap-2 p-3 border-b border-stone-100" role="tablist" aria-label="Gallery type">
              {tab('photos', `Photographs${photos.length ? ` (${photos.length})` : ''}`, photos.length === 0)}
              {tab('plan', 'Plan-based views')}
            </div>

            {effectiveMode === 'photos' && photo ? (
              <>
                <div className="relative bg-stone-900 flex items-center justify-center min-h-[300px] lg:min-h-[440px] flex-1">
                  <img key={photo.url} src={photo.url} alt={`${house.name} — reference photograph ${safeIndex + 1}`} referrerPolicy="no-referrer"
                    className="max-w-full max-h-[60vh] object-contain"
                    onError={() => setFailed(f => (f.includes(photo.url) ? f : [...f, photo.url]))} />
                  {photos.length > 1 && (
                    <>
                      <button type="button" aria-label="Previous photograph" onClick={prev} className="absolute left-3 top-1/2 -translate-y-1/2 p-2 bg-white/90 hover:bg-white rounded-full shadow-lg"><ChevronLeft className="w-5 h-5 text-stone-700" /></button>
                      <button type="button" aria-label="Next photograph" onClick={next} className="absolute right-3 top-1/2 -translate-y-1/2 p-2 bg-white/90 hover:bg-white rounded-full shadow-lg"><ChevronRight className="w-5 h-5 text-stone-700" /></button>
                    </>
                  )}
                  <div className="absolute bottom-3 left-3 bg-black/60 rounded-lg px-3 py-1.5 text-xs text-white">{photoCredit(photo)}</div>
                  <div className="absolute bottom-3 right-3 bg-black/60 rounded-lg px-3 py-1.5 text-sm text-white" aria-live="polite">{safeIndex + 1} / {photos.length}</div>
                </div>
                {photos.length > 1 && (
                  <div className="flex gap-2 p-2 overflow-x-auto bg-stone-50 border-t border-stone-100" aria-label="Photograph thumbnails">
                    {photos.map((p, i) => (
                      <button key={p.url} type="button" aria-label={`Photograph ${i + 1}`} aria-current={i === safeIndex} onClick={() => setIndex(i)}
                        className={`shrink-0 w-20 h-14 rounded-md overflow-hidden border-2 ${i === safeIndex ? 'border-amber-500' : 'border-transparent hover:border-amber-300'}`}>
                        <img src={p.thumbUrl && i === 0 ? p.thumbUrl : p.url} alt="" loading="lazy" referrerPolicy="no-referrer" className="w-full h-full object-cover"
                          onError={() => setFailed(f => (f.includes(p.url) ? f : [...f, p.url]))} />
                      </button>
                    ))}
                  </div>
                )}
              </>
            ) : effectiveMode === 'plan' ? (
              <div className="flex-1 min-h-[300px] lg:min-h-[440px] flex flex-col">
                <div className="flex-1 min-h-[320px]"><HouseGallery typeName={house.name} /></div>
                <p className="px-4 py-2 text-xs text-stone-500 bg-white border-t border-stone-100">
                  Generated illustrations of one sample {house.name} plan (40 × 60 ft plot, road to the south), drawn from the same geometry as the 2D plan and the 3D viewer. Not photographs.
                </p>
              </div>
            ) : (
              <div className="flex-1 min-h-[300px] flex flex-col items-center justify-center gap-2 text-stone-400 bg-stone-50">
                <ImageOff className="w-10 h-10" /><p className="text-sm">No photograph available for this type.</p>
              </div>
            )}
          </div>

          <aside className="lg:w-72 border-t lg:border-t-0 lg:border-l border-stone-200 flex flex-col overflow-y-auto">
            <div className="p-4">
              <div className="bg-stone-50 rounded-xl p-4 space-y-2 text-sm">
                <div className="flex items-center gap-2 text-stone-600"><Maximize className="w-4 h-4 text-amber-600" /><span>Min plot: {house.minPlotSize}</span></div>
                <div className="flex items-center gap-2 text-stone-600"><BedDouble className="w-4 h-4 text-amber-600" /><span>{house.bedrooms} Bedrooms</span></div>
                <div className="flex items-center gap-2 text-stone-600"><Building className="w-4 h-4 text-amber-600" /><span>{house.floors} Floor{house.floors > 1 ? 's' : ''}</span></div>
                <div className="flex items-center gap-2 text-stone-600"><Check className="w-4 h-4 text-amber-600" /><span>{house.approxArea}</span></div>
              </div>
              <div className="mt-3 flex flex-wrap gap-1.5">
                {house.features.map(f => <span key={f} className="text-xs bg-stone-100 text-stone-600 px-2 py-1 rounded-full">{f}</span>)}
              </div>
              <div className="mt-3 flex items-start gap-2 bg-blue-50 rounded-lg p-3 text-xs text-blue-700">
                <Info className="w-4 h-4 mt-0.5 shrink-0" />
                <span>
                  {effectiveMode === 'photos'
                    ? 'Photographs are reference images by different photographers and may show different homes. Your floor plan and 3D model are generated from your plot size and room choices, and the 3D viewer turns one model through front, rear, left, right, top and perspective cameras.'
                    : 'These views are of one generated sample building. Your own plan and 3D model are generated from your plot size and room choices.'}
                </span>
              </div>
            </div>
            <div className="mt-auto p-4 border-t border-stone-200">
              <button type="button" onClick={() => onSelect(house)} className="w-full flex items-center justify-center gap-2 bg-amber-600 hover:bg-amber-700 text-white font-medium px-4 py-3 rounded-lg transition-colors">
                {selected ? 'Continue with' : 'Select'} {house.name}<ArrowRight className="w-4 h-4" />
              </button>
              <button type="button" onClick={onClose} className="w-full flex items-center justify-center gap-1.5 text-stone-500 hover:text-stone-700 font-medium px-4 py-2 mt-2"><ArrowLeft className="w-4 h-4" />Back to house types</button>
            </div>
          </aside>
        </div>
      </div>
    </div>
  );
}
