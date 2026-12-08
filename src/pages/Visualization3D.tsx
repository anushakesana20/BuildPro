import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import PlanRequired from '@/components/PlanRequired';
import { useProject } from '@/context/ProjectContext';
import Viewer3D from '@/components/Viewer3D';
import HouseViewsPanel from '@/components/HouseViewsPanel';
import { EXTERIOR_STYLES, WALL_FINISHES, ROOF_STYLES, WINDOW_STYLES } from '@/data/constants';
import {
  Box, LayoutGrid, Calculator, Palette, Home, Sofa, RotateCw,
  ArrowLeft, ArrowRight, ArrowDown, Settings, X, Info, Paintbrush,
} from 'lucide-react';

const EXTERIOR_COLOURS = [
  { name: 'White', value: '#f5f5f5' },
  { name: 'Cream', value: '#f5ead7' },
  { name: 'Grey', value: '#9ca3af' },
  { name: 'Beige', value: '#d4c5a9' },
  { name: 'Brown', value: '#8b7355' },
  { name: 'Blue', value: '#6b8eab' },
  { name: 'Green', value: '#7a9b76' },
];

export default function Visualization3D() {
  const { floorPlans, currentFloor, setCurrentFloor, stylePrefs, setStylePrefs, plot, houseType, project, plansUpToDate } = useProject();
  const navigate = useNavigate();
  const [mode, setMode] = useState<'exterior' | 'interior'>('exterior');
  const [cameraView, setCameraView] = useState('perspective');
  const [showStylePanel, setShowStylePanel] = useState(false);
  const [showInfo, setShowInfo] = useState(false);
  const [showColourPanel, setShowColourPanel] = useState(false);

  if (!plansUpToDate) return <PlanRequired what="the 3D model" />;

  const viewButtons = [
    { id: 'front', label: 'Front', icon: ArrowRight },
    { id: 'rear', label: 'Rear', icon: ArrowLeft },
    { id: 'left', label: 'Left', icon: ArrowLeft },
    { id: 'right', label: 'Right', icon: ArrowRight },
    { id: 'top', label: 'Top', icon: ArrowDown },
    { id: 'perspective', label: 'Perspective', icon: Box },
    { id: 'reset', label: 'Reset', icon: RotateCw },
  ];

  const thumbnails = [
    { id: 'perspective', label: 'Persp.' },
    { id: 'front', label: 'Front' },
    { id: 'rear', label: 'Rear' },
    { id: 'left', label: 'Left' },
    { id: 'right', label: 'Right' },
    { id: 'top', label: 'Top' },
  ];

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-8">
      {/* Header */}
      <div className="flex flex-wrap items-center justify-between gap-4 mb-5">
        <div>
          <div className="text-sm text-amber-600 font-medium mb-1">Step 5</div>
          <h1 className="text-3xl font-bold text-stone-900">3D Visualization</h1>
          <p className="text-stone-600 mt-1">
            {project?.name || 'Untitled'} · {plot.length_ft} × {plot.width_ft} ft · {houseType} · {plot.floors} floor{plot.floors > 1 ? 's' : ''}
          </p>
          <p className="text-xs text-stone-500 mt-0.5">
            Built from your 2D plan and the {houseType} style. “Front” is the road side ({floorPlans[0]?.frontWall ?? 'south'}); the camera buttons move around this one model.
          </p>
        </div>
        <div className="flex gap-2">
          <button onClick={() => navigate('/plan/floor-plan')} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
            <LayoutGrid className="w-4 h-4" />
            2D Plan
          </button>
          <button onClick={() => navigate('/plan/cost')} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-amber-600 text-white hover:bg-amber-700">
            <Calculator className="w-4 h-4" />
            Cost
          </button>
        </div>
      </div>

      {/* Mode toggle */}
      <div className="flex gap-2 mb-4">
        <button
          onClick={() => setMode('exterior')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            mode === 'exterior' ? 'bg-amber-600 text-white' : 'bg-white border border-stone-300 text-stone-600'
          }`}
        >
          <Home className="w-4 h-4" />
          Exterior
        </button>
        <button
          onClick={() => setMode('interior')}
          className={`flex items-center gap-2 px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
            mode === 'interior' ? 'bg-amber-600 text-white' : 'bg-white border border-stone-300 text-stone-600'
          }`}
        >
          <Sofa className="w-4 h-4" />
          Interior
        </button>
      </div>

      {/* Floor tabs for interior */}
      {floorPlans.length > 1 && mode === 'interior' && (
        <div className="flex gap-2 mb-4">
          {floorPlans.map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrentFloor(i)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                currentFloor === i ? 'bg-stone-800 text-white' : 'bg-white border border-stone-300 text-stone-600'
              }`}
            >
              {i === 0 ? 'Ground Floor' : i === 1 ? 'First Floor' : i === 2 ? 'Second Floor' : `Floor ${i + 1}`}
            </button>
          ))}
        </div>
      )}

      {/* Main 3D viewer with left toolbar */}
      <div className="flex gap-4">
        {/* Left toolbar */}
        <div className="flex flex-col gap-2 w-14 shrink-0">
          {/* View buttons */}
          {viewButtons.map(btn => {
            const Icon = btn.icon;
            return (
              <button
                key={btn.id}
                onClick={() => setCameraView(btn.id)}
                title={btn.label}
                className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all ${
                  cameraView === btn.id
                    ? 'bg-amber-600 text-white shadow-md'
                    : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50 hover:border-amber-300'
                }`}
              >
                <Icon className="w-5 h-5" />
              </button>
            );
          })}
          <div className="h-px bg-stone-200 my-1" />
          {/* Colour panel toggle */}
          <button
            onClick={() => { setShowColourPanel(!showColourPanel); setShowStylePanel(false); setShowInfo(false); }}
            title="Exterior Colour"
            className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all ${
              showColourPanel ? 'bg-stone-800 text-white' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Paintbrush className="w-5 h-5" />
          </button>
          {/* Style panel toggle */}
          <button
            onClick={() => { setShowStylePanel(!showStylePanel); setShowColourPanel(false); setShowInfo(false); }}
            title="Style Settings"
            className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all ${
              showStylePanel ? 'bg-stone-800 text-white' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Settings className="w-5 h-5" />
          </button>
          {/* Info toggle */}
          <button
            onClick={() => { setShowInfo(!showInfo); setShowColourPanel(false); setShowStylePanel(false); }}
            title="Building Info"
            className={`flex items-center justify-center w-12 h-12 rounded-xl transition-all ${
              showInfo ? 'bg-stone-800 text-white' : 'bg-white border border-stone-200 text-stone-600 hover:bg-stone-50'
            }`}
          >
            <Info className="w-5 h-5" />
          </button>
        </div>

        {/* 3D Canvas + thumbnails */}
        <div className="flex-1 min-w-0">
          <div className="rounded-xl overflow-hidden border border-stone-200 shadow-lg relative" style={{ height: '560px' }}>
            <Viewer3D
              floorPlans={floorPlans}
              currentFloor={currentFloor}
              style={stylePrefs}
              mode={mode}
              houseType={houseType}
              cameraView={cameraView}
              showGrid={false}
            />

            {/* Instruction overlay */}
            <div className="absolute bottom-3 left-1/2 -translate-x-1/2 bg-black/50 backdrop-blur-sm text-white text-xs px-4 py-1.5 rounded-full">
              Same 3D model, different camera · Drag to rotate · Scroll to zoom · Right click to pan
            </div>

            {/* View label */}
            <div className="absolute top-3 left-3 bg-white/90 backdrop-blur-sm text-stone-800 text-xs font-medium px-3 py-1.5 rounded-lg capitalize shadow-sm">
              {cameraView} View
            </div>
          </div>

          {/* View thumbnails */}
          <div className="mt-3 flex gap-2 justify-center">
            {thumbnails.map(thumb => (
              <button
                key={thumb.id}
                onClick={() => setCameraView(thumb.id)}
                className={`group relative w-20 h-14 rounded-lg overflow-hidden border-2 transition-all ${
                  cameraView === thumb.id
                    ? 'border-amber-500 shadow-md'
                    : 'border-stone-200 hover:border-amber-300'
                }`}
              >
                <div className="absolute inset-0 bg-gradient-to-br from-sky-100 to-stone-200 flex items-center justify-center">
                  <Box className={`w-5 h-5 ${cameraView === thumb.id ? 'text-amber-600' : 'text-stone-400'}`} />
                </div>
                <span className={`absolute bottom-0.5 left-0 right-0 text-center text-[10px] font-medium ${
                  cameraView === thumb.id ? 'text-amber-700' : 'text-stone-500'
                }`}>
                  {thumb.label}
                </span>
              </button>
            ))}
          </div>
        </div>

        {/* Right side: colour panel, style panel, or info panel */}
        {showColourPanel && (
          <div className="w-72 shrink-0 space-y-4">
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Paintbrush className="w-5 h-5 text-amber-600" />
                  <h3 className="font-semibold text-stone-900">Exterior Colour</h3>
                </div>
                <button onClick={() => setShowColourPanel(false)} className="text-stone-400 hover:text-stone-600">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <div className="grid grid-cols-4 gap-2">
                  {EXTERIOR_COLOURS.map(c => (
                    <button
                      key={c.value}
                      onClick={() => setStylePrefs({ ...stylePrefs, wallColor: c.value })}
                      title={c.name}
                      className={`relative h-14 rounded-lg border-2 transition-all ${
                        stylePrefs.wallColor.toLowerCase() === c.value.toLowerCase()
                          ? 'border-amber-500 shadow-md ring-2 ring-amber-200'
                          : 'border-stone-200 hover:border-amber-300'
                      }`}
                      style={{ backgroundColor: c.value }}
                    >
                      <span className="absolute bottom-0.5 left-0 right-0 text-center text-[10px] font-medium text-stone-700 bg-white/70 rounded">
                        {c.name}
                      </span>
                    </button>
                  ))}
                </div>
                <div className="pt-2 border-t border-stone-100">
                  <label className="text-xs text-stone-500 mb-2 block">Custom Colour</label>
                  <div className="flex gap-2 items-center">
                    <input
                      type="color"
                      value={stylePrefs.wallColor}
                      onChange={e => setStylePrefs({ ...stylePrefs, wallColor: e.target.value })}
                      className="w-12 h-10 rounded border border-stone-300 cursor-pointer"
                    />
                    <span className="text-sm text-stone-600 font-mono">{stylePrefs.wallColor}</span>
                  </div>
                </div>
                <p className="text-xs text-stone-400 leading-relaxed pt-1">
                  Selecting a colour changes the actual 3D house exterior. The colour stays applied when you rotate, zoom, or switch views.
                </p>
              </div>
            </div>
          </div>
        )}

        {showStylePanel && !showColourPanel && (
          <div className="w-72 shrink-0 space-y-4">
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <div className="flex items-center gap-2">
                  <Palette className="w-5 h-5 text-amber-600" />
                  <h3 className="font-semibold text-stone-900">Customize Style</h3>
                </div>
                <button onClick={() => setShowStylePanel(false)} className="text-stone-400 hover:text-stone-600">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-stone-500">Exterior Style</label>
                  <select
                    value={stylePrefs.exteriorStyle}
                    onChange={e => {
                      const style = EXTERIOR_STYLES.find(s => s.id === e.target.value);
                      setStylePrefs({ ...stylePrefs, exteriorStyle: e.target.value, wallColor: style?.wallColor || stylePrefs.wallColor });
                    }}
                    className="w-full px-2 py-1.5 border border-stone-300 rounded text-sm"
                  >
                    {EXTERIOR_STYLES.map(s => <option key={s.id} value={s.id}>{s.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-stone-500">Wall Color</label>
                  <div className="flex gap-2 mt-1">
                    <input
                      type="color"
                      value={stylePrefs.wallColor}
                      onChange={e => setStylePrefs({ ...stylePrefs, wallColor: e.target.value })}
                      className="w-12 h-8 rounded border border-stone-300 cursor-pointer"
                    />
                    <span className="text-sm text-stone-600 flex items-center">{stylePrefs.wallColor}</span>
                  </div>
                </div>
                <div>
                  <label className="text-xs text-stone-500">Wall Finish</label>
                  <select
                    value={stylePrefs.wallFinish}
                    onChange={e => setStylePrefs({ ...stylePrefs, wallFinish: e.target.value })}
                    className="w-full px-2 py-1.5 border border-stone-300 rounded text-sm"
                  >
                    {WALL_FINISHES.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-stone-500">Roof Style</label>
                  <select
                    value={stylePrefs.roofStyle}
                    onChange={e => setStylePrefs({ ...stylePrefs, roofStyle: e.target.value })}
                    className="w-full px-2 py-1.5 border border-stone-300 rounded text-sm"
                  >
                    {ROOF_STYLES.map(r => <option key={r.id} value={r.id}>{r.label}</option>)}
                  </select>
                </div>
                <div>
                  <label className="text-xs text-stone-500">Window Style</label>
                  <select
                    value={stylePrefs.windowStyle}
                    onChange={e => setStylePrefs({ ...stylePrefs, windowStyle: e.target.value })}
                    className="w-full px-2 py-1.5 border border-stone-300 rounded text-sm"
                  >
                    {WINDOW_STYLES.map(w => <option key={w.id} value={w.id}>{w.label}</option>)}
                  </select>
                </div>
              </div>
            </div>
          </div>
        )}

        {showInfo && !showStylePanel && !showColourPanel && (
          <div className="w-72 shrink-0">
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <div className="flex items-center justify-between mb-3">
                <h3 className="font-semibold text-stone-900">Building Info</h3>
                <button onClick={() => setShowInfo(false)} className="text-stone-400 hover:text-stone-600">
                  <X className="w-4 h-4" />
                </button>
              </div>
              <div className="space-y-2 text-sm">
                <div className="flex justify-between"><span className="text-stone-600">House Type:</span><span className="font-medium">{houseType}</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Floors:</span><span className="font-medium">{plot.floors}</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Built-up:</span><span className="font-medium">{project?.builtup_area_sqft || 0} sq ft</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Plot:</span><span className="font-medium">{plot.length_ft} × {plot.width_ft} ft</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Plot Area:</span><span className="font-medium">{plot.length_ft * plot.width_ft} sq ft</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Buildable:</span><span className="font-medium">{project?.buildable_area_sqft || 0} sq ft</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Mode:</span><span className="font-medium capitalize">{mode}</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Roof:</span><span className="font-medium capitalize">{stylePrefs.roofStyle}</span></div>
                <div className="flex justify-between"><span className="text-stone-600">Style:</span><span className="font-medium capitalize">{stylePrefs.exteriorStyle}</span></div>
              </div>
              <div className="mt-4 pt-3 border-t border-stone-100">
                <p className="text-xs text-stone-500 leading-relaxed">
                  The 3D model is generated from your floor plan configuration and adapts to the selected building type.
                  Each house type produces a different roof shape, facade, and architectural style.
                </p>
              </div>
            </div>
          </div>
        )}
      </div>

      {/* Architectural views of the same generated plan (front / right / rear / left / top / perspective) */}
      <HouseViewsPanel floorPlans={floorPlans} houseType={houseType} />

      {/* House type indicator */}
      <div className="mt-4 flex items-center gap-3 bg-stone-50 rounded-lg p-3">
        <Home className="w-5 h-5 text-amber-600 shrink-0" />
        <div className="text-sm">
          <span className="text-stone-600">Showing 3D model for: </span>
          <span className="font-semibold text-stone-900">{houseType}</span>
          <span className="text-stone-400 mx-2">·</span>
          <span className="text-stone-600">Roof: </span>
          <span className="font-medium text-stone-700 capitalize">{stylePrefs.roofStyle}</span>
          <span className="text-stone-400 mx-2">·</span>
          <span className="text-stone-600">The house geometry adapts to the selected building type.</span>
        </div>
      </div>
    </div>
  );
}
