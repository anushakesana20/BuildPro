import { useState } from 'react';
import HouseGalleryModal from '@/components/HouseGalleryModal';
import HouseCardImage from '@/components/HouseCardImage';
import { photosForHouseType, photoCredit } from '@/data/housePhotos';
import { HOUSE_GALLERY } from '@/data/houseGallery.generated';
import type { HouseType } from '@/types';
import { useNavigate } from 'react-router-dom';
import { useProject } from '@/context/ProjectContext';
import { HOUSE_TYPES } from '@/data/constants';
import { ArrowRight, Check, Maximize, BedDouble, Building, Eye } from 'lucide-react';

export default function HouseTypeSelection() {
  const { setHouseType, houseType, requirements, setRequirements } = useProject();
  const navigate = useNavigate();
  const [galleryHouse, setGalleryHouse] = useState<HouseType | null>(null);

  const handleSelect = (houseName: string) => {
    // Choosing a type only records the choice. The plan is generated on the next step, once the
    // user's real room selections are known (generating here used stale default requirements).
    if (houseName !== houseType) {
      const house = HOUSE_TYPES.find(h => h.name === houseName);
      const beds = house ? parseInt(String(house.bedrooms), 10) : NaN;
      setHouseType(houseName);
      // a newly chosen type suggests its typical bedroom/bathroom count; the user can change both next
      if (Number.isFinite(beds) && beds >= 1 && beds <= 5 && beds !== requirements.bedrooms) {
        setRequirements({ ...requirements, bedrooms: beds, bathrooms: Math.max(1, Math.min(requirements.bathrooms, beds)) });
      }
    }
    navigate('/plan/requirements');
  };

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-6">
        <div className="text-sm text-amber-600 font-medium mb-1">Step 2</div>
        <h1 className="text-3xl font-bold text-stone-900">Choose Your House Type</h1>
        <p className="text-stone-600 mt-1">
          Select a house type that fits your plot. Each type generates a different floor plan and 3D model. Photographs are reference images; your plan and 3D model are generated from your plot and room choices.
        </p>
      </div>

      <div className="grid sm:grid-cols-2 lg:grid-cols-3 gap-6">
        {HOUSE_TYPES.map(house => (
          <div
            key={house.id}
            className="group text-left bg-white rounded-xl overflow-hidden border border-stone-200 hover:border-amber-300 hover:shadow-lg transition-all"
          >
            <button type="button" aria-label="Open photos and views" onClick={() => setGalleryHouse(house)}
              className="relative block w-full h-56 overflow-hidden cursor-pointer focus:outline-none focus:ring-2 focus:ring-amber-400">
              <HouseCardImage house={house} />
              <div className="pointer-events-none absolute inset-x-0 top-0 bg-gradient-to-b from-black/55 to-transparent px-4 pt-2 pb-6">
                <h3 className="text-lg font-bold text-white text-left">{house.name}</h3>
              </div>
              <span className="pointer-events-none absolute bottom-2 left-3 flex items-center gap-1 text-xs text-white bg-black/50 rounded-full px-2 py-1">
                <Eye className="w-3 h-3" />{(() => { const np = photosForHouseType(house.id).length; const nv = HOUSE_GALLERY[house.name]?.views.length ?? 0; return [np ? `${np} photo${np > 1 ? 's' : ''}` : '', nv ? `${nv} plan views` : ''].filter(Boolean).join(' + ') || 'No preview'; })()}
              </span>
            </button>
            {(() => { const p = photosForHouseType(house.id)[0]; return p ? <p className="px-5 pt-2 text-[11px] text-stone-400">{photoCredit(p)}</p> : null; })()}
            <div className="p-5">
              <p className="text-sm text-stone-600">{house.description}</p>
              <div className="mt-4 grid grid-cols-2 gap-3 text-xs">
                <div className="flex items-center gap-1.5 text-stone-600">
                  <Maximize className="w-4 h-4 text-amber-600" />
                  {house.minPlotSize}
                </div>
                <div className="flex items-center gap-1.5 text-stone-600">
                  <BedDouble className="w-4 h-4 text-amber-600" />
                  {house.bedrooms} Bedrooms
                </div>
                <div className="flex items-center gap-1.5 text-stone-600">
                  <Building className="w-4 h-4 text-amber-600" />
                  {house.floors} Floor{house.floors > 1 ? 's' : ''}
                </div>
                <div className="flex items-center gap-1.5 text-stone-600">
                  <Check className="w-4 h-4 text-amber-600" />
                  {house.approxArea}
                </div>
              </div>
              <div className="mt-4 flex flex-wrap gap-1.5">
                {house.features.map(f => (
                  <span key={f} className="text-xs bg-stone-100 text-stone-600 px-2 py-1 rounded-full">{f}</span>
                ))}
              </div>
              <div className="mt-4 flex items-center gap-2">
                <button type="button" aria-label="View gallery" onClick={() => setGalleryHouse(house)}
                  className="flex items-center gap-1.5 text-sm font-medium text-stone-600 hover:text-amber-600 transition-colors">
                  <Eye className="w-4 h-4" />View gallery
                </button>
                <button type="button" aria-label={`Select ${house.name}`} onClick={() => handleSelect(house.name)}
                  className={`ml-auto flex items-center gap-1.5 text-sm font-medium px-4 py-2 rounded-lg transition-all ${houseType === house.name ? 'bg-amber-600 text-white' : 'bg-amber-50 text-amber-700 hover:bg-amber-100'}`}>
                  {houseType === house.name ? 'Selected' : 'Select'}
                  <ArrowRight className="w-4 h-4" />
                </button>
              </div>
            </div>
          </div>
        ))}
      </div>

      {galleryHouse && (
        <HouseGalleryModal house={galleryHouse} selected={houseType === galleryHouse.name}
          onSelect={h => { setGalleryHouse(null); handleSelect(h.name); }} onClose={() => setGalleryHouse(null)} />
      )}
    </div>
  );
}
