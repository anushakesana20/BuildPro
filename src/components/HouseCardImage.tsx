import { useEffect, useState } from 'react';
import type { HouseType } from '@/types';
import { photosForHouseType } from '@/data/housePhotos';

/**
 * Card image for a building type: the genuine photograph when it loads, otherwise the generated illustration, otherwise a plain
 * placeholder. The badge always says which one is shown. Photographs are cropped to fill (object-cover), illustrations are never
 * cropped or stretched (object-contain).
 */
export default function HouseCardImage({ house, className = '' }: { house: HouseType; className?: string }) {
  const photo = photosForHouseType(house.id)[0];
  const [stage, setStage] = useState<'photo' | 'illustration' | 'none'>(photo ? 'photo' : 'illustration');
  useEffect(() => { setStage(photo ? 'photo' : 'illustration'); }, [photo, house.id]);

  if (stage === 'photo' && photo) {
    return (
      <>
        <img src={photo.thumbUrl ?? photo.url} alt={`${house.name} — reference photograph`} loading="lazy" referrerPolicy="no-referrer"
          className={`w-full h-full object-cover ${className}`} onError={() => setStage('illustration')} />
        <span className="absolute top-2 right-2 text-[10px] bg-white/85 text-stone-700 rounded px-1.5 py-0.5">Photo</span>
      </>
    );
  }
  if (stage === 'illustration' && house.image) {
    return (
      <div className="w-full h-full bg-sky-50 flex items-center justify-center">
        <img src={house.image} alt={`${house.name} — generated illustration`} loading="lazy" className="max-w-full max-h-full object-contain" onError={() => setStage('none')} />
        <span className="absolute top-2 right-2 text-[10px] bg-white/85 text-stone-700 rounded px-1.5 py-0.5">Illustration</span>
      </div>
    );
  }
  return <div className="w-full h-full bg-stone-100 flex items-center justify-center text-sm text-stone-500" role="img" aria-label={`${house.name}: no image available`}>No preview available</div>;
}
