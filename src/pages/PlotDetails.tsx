import { useState, useMemo, useEffect } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProject } from '@/context/ProjectContext';
import { ROAD_DIRECTIONS, FACING_DIRECTIONS } from '@/data/constants';
import { calculateBuildableArea } from '@/utils/floorPlanEngine';
import { buildPlotFrame } from '@/utils/floorplan/frame';
import { ArrowRight, AlertCircle } from 'lucide-react';
import type { PlotDetails as PlotType } from '@/types';

const FT_PER_M = 1 / 0.3048;

/** Dimension input that shows/accepts the chosen unit but always reports FEET (the engine's unit). */
function DimInput({ valueFt, unit, onChangeFt, allowZero = false, className, label }: {
  valueFt: number; unit: 'ft' | 'm'; onChangeFt: (ft: number) => void; allowZero?: boolean; className: string; label: string;
}) {
  const show = (ft: number) => (ft || (allowZero && ft === 0) ? String(unit === 'm' ? +(ft / FT_PER_M).toFixed(2) : ft) : '');
  const [text, setText] = useState(show(valueFt));
  const [focused, setFocused] = useState(false);
  useEffect(() => { if (!focused) setText(show(valueFt)); // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [valueFt, unit, focused]);
  return (
    <input
      type="number" step="any" min={0} value={text} className={className} aria-label={label}
      onFocus={() => setFocused(true)} onBlur={() => setFocused(false)}
      onChange={e => {
        setText(e.target.value);
        const v = parseFloat(e.target.value);
        onChangeFt(Number.isFinite(v) ? Math.round((unit === 'm' ? v * FT_PER_M : v) * 1000) / 1000 : 0);
      }}
    />
  );
}

export default function PlotDetails() {
  const { plot, setPlot } = useProject();
  const navigate = useNavigate();
  const [errors, setErrors] = useState<Record<string, string>>({});

  const localPlot: PlotType = plot;
  const unit: 'ft' | 'm' = plot.unit ?? 'ft';
  const unitName = unit === 'm' ? 'metres' : 'feet';

  const update = (field: keyof PlotType, value: string | number) => {
    setPlot({ ...localPlot, [field]: value });
  };

  const validate = (): boolean => {
    const e: Record<string, string> = {};
    if (localPlot.length_ft <= 0) e.length_ft = 'Length must be greater than 0';
    if (localPlot.width_ft <= 0) e.width_ft = 'Width must be greater than 0';
    if (localPlot.length_ft > 500) e.length_ft = 'Length seems too large (max 500 ft)';
    if (localPlot.width_ft > 500) e.width_ft = 'Width seems too large (max 500 ft)';
    if (localPlot.floors < 1) e.floors = 'At least 1 floor required';
    if (localPlot.floors > 5) e.floors = 'Maximum 5 floors allowed';
    if (localPlot.frontSetback < 0) e.frontSetback = 'Cannot be negative';
    if (localPlot.rearSetback < 0) e.rearSetback = 'Cannot be negative';
    if (localPlot.leftSetback < 0) e.leftSetback = 'Cannot be negative';
    if (localPlot.rightSetback < 0) e.rightSetback = 'Cannot be negative';
    const buildable = calculateBuildableArea(localPlot);
    if (buildable <= 0) e.buildable = 'Buildable area must be positive. Reduce setbacks.';
    setErrors(e);
    return Object.keys(e).length === 0;
  };

  const handleNext = () => {
    if (validate()) navigate('/plan/house-type');
  };

  const plotArea = localPlot.length_ft * localPlot.width_ft;
  const buildableArea = calculateBuildableArea(localPlot);
  // Buildable rectangle comes from the shared frame module so the road side, setbacks and the
  // generated floor plan always agree (front setback is on the ROAD side).
  const frame = buildPlotFrame(localPlot);
  const buildableWidth = frame.buildable.width;
  const buildableHeight = frame.buildable.height;

  // Scale for visualization
  const maxDim = Math.max(localPlot.length_ft, localPlot.width_ft);
  const scale = maxDim > 0 ? 380 / maxDim : 1;
  const plotW = localPlot.length_ft * scale;
  const plotH = localPlot.width_ft * scale;
  const buildX = frame.buildable.x * scale;
  const buildY = frame.buildable.y * scale;
  const buildW = buildableWidth * scale;
  const buildH = buildableHeight * scale;

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="mb-6">
        <div className="flex items-center gap-2 text-sm text-amber-600 font-medium mb-1">
          <span>Step 1</span>
        </div>
        <h1 className="text-3xl font-bold text-stone-900">Enter Your Plot Details</h1>
        <p className="text-stone-600 mt-1">Input your land measurements to calculate plot and buildable area.</p>
      </div>

      <div className="grid lg:grid-cols-2 gap-8">
        {/* Form */}
        <div className="bg-white rounded-xl border border-stone-200 p-6">
          <div className="grid sm:grid-cols-2 gap-4">
            <div className="sm:col-span-2 flex items-center gap-3" role="group" aria-label="Measurement unit">
              <span className="text-sm font-medium text-stone-700">Measurement unit</span>
              {(['ft', 'm'] as const).map(u => (
                <button key={u} type="button" aria-pressed={unit === u} onClick={() => update('unit', u)}
                  className={`px-3 py-1 rounded-lg text-sm border ${unit === u ? 'bg-amber-600 text-white border-amber-600' : 'bg-white text-stone-600 border-stone-300 hover:bg-stone-50'}`}>
                  {u === 'ft' ? 'Feet' : 'Metres'}
                </button>
              ))}
              <span className="text-xs text-stone-500">Plans are drawn and priced in feet; metric values are converted.</span>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Plot Length ({unitName})</label>
              <DimInput label="Plot length" valueFt={localPlot.length_ft} unit={unit} onChangeFt={v => update('length_ft', v)} className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none" />
              {errors.length_ft && <p className="text-xs text-red-600 mt-1">{errors.length_ft}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Plot Width ({unitName})</label>
              <DimInput label="Plot width" valueFt={localPlot.width_ft} unit={unit} onChangeFt={v => update('width_ft', v)} className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none" />
              {errors.width_ft && <p className="text-xs text-red-600 mt-1">{errors.width_ft}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Number of Floors</label>
              <input
                type="number"
                min={1}
                max={5}
                value={localPlot.floors || ''}
                aria-label="Number of floors"
                onChange={e => update('floors', parseInt(e.target.value) || 1)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
              />
              {errors.floors && <p className="text-xs text-red-600 mt-1">{errors.floors}</p>}
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Location (City/Area)</label>
              <input
                type="text"
                value={localPlot.location}
                onChange={e => update('location', e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
                placeholder="e.g. Bengaluru"
              />
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Road Direction</label>
              <select
                value={localPlot.roadDirection}
                onChange={e => update('roadDirection', e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
              >
                {ROAD_DIRECTIONS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
            <div>
              <label className="block text-sm font-medium text-stone-700 mb-1">Plot Facing</label>
              <select
                value={localPlot.plotFacing}
                onChange={e => update('plotFacing', e.target.value)}
                className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 focus:border-amber-500 outline-none"
              >
                {FACING_DIRECTIONS.map(d => <option key={d} value={d}>{d}</option>)}
              </select>
            </div>
          </div>

          <div className="mt-4 pt-4 border-t border-stone-200">
            <h3 className="text-sm font-semibold text-stone-700 mb-3">Setbacks (optional, in feet)</h3>
            <div className="grid sm:grid-cols-2 gap-4">
              <div>
                <label className="block text-xs text-stone-600 mb-1">Front Setback ({unitName})</label>
                <DimInput allowZero label="Front setback" valueFt={localPlot.frontSetback} unit={unit} onChangeFt={v => update('frontSetback', v)} className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-stone-600 mb-1">Rear Setback ({unitName})</label>
                <DimInput allowZero label="Rear setback" valueFt={localPlot.rearSetback} unit={unit} onChangeFt={v => update('rearSetback', v)} className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-stone-600 mb-1">Left Setback ({unitName})</label>
                <DimInput allowZero label="Left setback" valueFt={localPlot.leftSetback} unit={unit} onChangeFt={v => update('leftSetback', v)} className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 outline-none" />
              </div>
              <div>
                <label className="block text-xs text-stone-600 mb-1">Right Setback ({unitName})</label>
                <DimInput allowZero label="Right setback" valueFt={localPlot.rightSetback} unit={unit} onChangeFt={v => update('rightSetback', v)} className="w-full px-3 py-2 border border-stone-300 rounded-lg focus:ring-2 focus:ring-amber-500 outline-none" />
              </div>
            </div>
          </div>

          {errors.buildable && (
            <div className="mt-4 bg-red-50 border border-red-200 rounded-lg p-3 flex items-start gap-2">
              <AlertCircle className="w-5 h-5 text-red-500 shrink-0 mt-0.5" />
              <p className="text-sm text-red-700">{errors.buildable}</p>
            </div>
          )}

          <div className="mt-6 grid grid-cols-2 gap-4">
            <div className="bg-stone-50 rounded-lg p-3">
              <p className="text-xs text-stone-500">Plot Area</p>
              <p className="text-xl font-bold text-stone-900">{plotArea.toLocaleString()} sq ft</p>
            </div>
            <div className="bg-amber-50 rounded-lg p-3">
              <p className="text-xs text-amber-700">Buildable Area</p>
              <p className="text-xl font-bold text-amber-800">{buildableArea.toLocaleString()} sq ft</p>
            </div>
          </div>

          <button
            onClick={handleNext}
            className="mt-6 w-full bg-amber-600 hover:bg-amber-700 text-white font-medium py-2.5 rounded-lg transition-colors flex items-center justify-center gap-2"
          >
            Continue to House Type
            <ArrowRight className="w-5 h-5" />
          </button>
        </div>

        {/* Visualization */}
        <div className="bg-white rounded-xl border border-stone-200 p-6">
          <h3 className="font-semibold text-stone-900 mb-4">Plot Visualization</h3>
          <div className="relative bg-stone-50 rounded-lg p-6 flex items-center justify-center">
            <svg viewBox={`-60 -40 ${plotW + 120} ${plotH + 80}`} className="w-full max-w-lg">
              {/* Road (on the side selected as road direction) */}
              {frame.road === 'south' && (<><rect x="-20" y={plotH + 10} width={plotW + 40} height="20" fill="#9ca3af" /><text x={plotW / 2} y={plotH + 25} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="bold">ROAD</text></>)}
              {frame.road === 'north' && (<><rect x="-20" y={-30} width={plotW + 40} height="20" fill="#9ca3af" /><text x={plotW / 2} y={-15} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="bold">ROAD</text></>)}
              {frame.road === 'east' && (<><rect x={plotW + 10} y="-20" width="20" height={plotH + 40} fill="#9ca3af" /><text x={plotW + 20} y={plotH / 2} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="bold" transform={`rotate(90, ${plotW + 20}, ${plotH / 2})`}>ROAD</text></>)}
              {frame.road === 'west' && (<><rect x={-30} y="-20" width="20" height={plotH + 40} fill="#9ca3af" /><text x={-20} y={plotH / 2} textAnchor="middle" fontSize="10" fill="#fff" fontWeight="bold" transform={`rotate(-90, -20, ${plotH / 2})`}>ROAD</text></>)}

              {/* Plot boundary */}
              <rect x="0" y="0" width={plotW} height={plotH} fill="none" stroke="#78716c" strokeWidth="2" strokeDasharray="4 2" />

              {/* Buildable area */}
              {buildW > 0 && buildH > 0 && (
                <rect x={buildX} y={buildY} width={buildW} height={buildH} fill="#fef3c7" stroke="#d97706" strokeWidth="1.5" />
              )}

              {/* Setback labels, placed on the correct physical side */}
              {(() => {
                const sb = frame.setbacks;
                const L = frame.plotLength * scale, Wd = frame.plotWidth * scale;
                const sides: Record<string, { label: string; v: number }> = {};
                const map = {
                  south: { south: ['Front', sb.front], north: ['Rear', sb.rear], west: ['Left', sb.left], east: ['Right', sb.right] },
                  north: { north: ['Front', sb.front], south: ['Rear', sb.rear], east: ['Left', sb.left], west: ['Right', sb.right] },
                  east: { east: ['Front', sb.front], west: ['Rear', sb.rear], south: ['Left', sb.left], north: ['Right', sb.right] },
                  west: { west: ['Front', sb.front], east: ['Rear', sb.rear], north: ['Left', sb.left], south: ['Right', sb.right] },
                }[frame.road] as unknown as Record<string, [string, number]>;
                for (const k of Object.keys(map)) sides[k] = { label: map[k][0], v: map[k][1] };
                const t = (k: string, x: number, y: number) => sides[k].v > 0 ? (
                  <text key={k} x={x} y={y} textAnchor="middle" fontSize="7" fill="#92400e">{sides[k].label}: {sides[k].v}'</text>
                ) : null;
                return (<>
                  {t('north', L / 2, (sides.north.v * scale) / 2 + 3)}
                  {t('south', L / 2, Wd - (sides.south.v * scale) / 2 + 3)}
                  {t('west', (sides.west.v * scale) / 2, Wd / 2)}
                  {t('east', L - (sides.east.v * scale) / 2, Wd / 2)}
                </>);
              })()}

              {/* Dimension labels */}
              <text x={plotW / 2} y="-10" textAnchor="middle" fontSize="10" fill="#44403c" fontWeight="bold">
                {localPlot.length_ft}'
              </text>
              <text x={-15} y={plotH / 2} textAnchor="middle" fontSize="10" fill="#44403c" fontWeight="bold" transform={`rotate(-90, -15, ${plotH / 2})`}>
                {localPlot.width_ft}'
              </text>

              {/* North arrow */}
              <g transform={`translate(${plotW + 30}, 0)`}>
                <circle cx="0" cy="0" r="15" fill="white" stroke="#78716c" strokeWidth="1" />
                <path d="M 0,-10 L -5,5 L 0,2 L 5,5 Z" fill="#dc2626" />
                <text x="0" y="14" textAnchor="middle" fontSize="8" fill="#78716c" fontWeight="bold">N</text>
              </g>
            </svg>
          </div>

          <div className="mt-4 space-y-2 text-sm">
            <div className="flex justify-between">
              <span className="text-stone-600">Plot Length:</span>
              <span className="font-medium text-stone-900">{localPlot.length_ft} ft</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-600">Plot Width:</span>
              <span className="font-medium text-stone-900">{localPlot.width_ft} ft</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-600">Plot Area:</span>
              <span className="font-medium text-stone-900">{plotArea.toLocaleString()} sq ft</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-600">Buildable Width:</span>
              <span className="font-medium text-stone-900">{buildableWidth.toFixed(0)} ft</span>
            </div>
            <div className="flex justify-between">
              <span className="text-stone-600">Buildable Height:</span>
              <span className="font-medium text-stone-900">{buildableHeight.toFixed(0)} ft</span>
            </div>
            <div className="flex justify-between pt-2 border-t border-stone-200">
              <span className="text-stone-600">Approx. Buildable Area:</span>
              <span className="font-bold text-amber-700">{buildableArea.toLocaleString()} sq ft</span>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
