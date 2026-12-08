import { useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { useProject } from '@/context/ProjectContext';
import FloorPlanCanvas from '@/components/FloorPlanCanvas';
import { editRoom, addRoom, removeRoom, type EditResult } from '@/utils/floorplan/edit';
import { Download, Edit3, RotateCcw, Box, Calculator, Plus, Trash2, AlertTriangle, Save, RefreshCw, Check } from 'lucide-react';
import PlanRequired from '@/components/PlanRequired';
import RoomSummary from '@/components/RoomSummary';
import { useAuth } from '@/context/AuthContext';
import { supabase } from '@/lib/supabase';
import { saveProjectBundle } from '@/utils/projectPersistence';
import type { FloorPlanData } from '@/types';

export default function FloorPlanView() {
  const { floorPlans, generationWarnings, currentFloor, setCurrentFloor, plot, requirements, generatePlans, updateFloorPlan, project, houseType, plansUpToDate, isGenerating, generationFailed, loadNotice, markSaved } = useProject();
  const { session } = useAuth();
  const [saving, setSaving] = useState(false);
  const [saveMsg, setSaveMsg] = useState<{ ok: boolean; text: string } | null>(null);
  const navigate = useNavigate();
  const [editMode, setEditMode] = useState(false);
  const [selectedRoom, setSelectedRoom] = useState<string | null>(null);
  const [showFurniture, setShowFurniture] = useState(true);
  const [editMsg, setEditMsg] = useState<string | null>(null);

  // No plan that matches the current inputs: explain why (generating / not placeable / stale / none yet)
  if (isGenerating || generationFailed || floorPlans.length === 0 || !plansUpToDate) return <PlanRequired what="the floor plan" />;

  const currentPlan = floorPlans[currentFloor] || floorPlans[0];

  // Edits are validated (buildable area, overlaps, minimum sizes) and the walls/doors/windows/
  // furniture are re-derived from the new rooms, so nothing can end up outside or disconnected.
  const applyEdit = (r: EditResult) => {
    if (r.error) { setEditMsg(r.error); return; }
    setEditMsg(r.issues.length ? `Circulation warning: ${r.issues[0]}` : null);
    updateFloorPlan(currentFloor, r.plan);
  };

  const handleRoomMove = (roomId: string, x: number, y: number) => {
    const res = editRoom(currentPlan, roomId, { x, y }, houseType, floorPlans.length);
    if (res.error) { setEditMsg(res.error); return; }   // keep the last valid position while dragging
    applyEdit(res);
  };

  const handleRoomResize = (roomId: string, width: number, height: number) => {
    applyEdit(editRoom(currentPlan, roomId, { width, height }, houseType, floorPlans.length));
  };

  const handleSave = async () => {
    if (!session) { navigate('/login'); return; }
    setSaving(true);
    setSaveMsg(null);
    try {
      if (!project) throw new Error('There is no project to save.');
      const { projectId } = await saveProjectBundle(supabase, { userId: session.user.id, project, floorPlans, status: 'planning' });
      markSaved(projectId);
      setSaveMsg({ ok: true, text: 'Project and floor plans saved.' });
    } catch (e) {
      setSaveMsg({ ok: false, text: e instanceof Error ? e.message : 'Saving failed.' });
    } finally {
      setSaving(false);
    }
  };

  const handleReset = () => {
    void generatePlans();
    setEditMode(false);
    setSelectedRoom(null);
  };

  const handleAddRoom = () => {
    applyEdit(addRoom(currentPlan, 'store', 'New Room', houseType));
  };

  const handleRemoveRoom = (roomId: string) => {
    applyEdit(removeRoom(currentPlan, roomId, houseType));
    setSelectedRoom(null);
  };

  const handleRenameRoom = (roomId: string, name: string) => {
    const updated: FloorPlanData = {
      ...currentPlan,
      rooms: currentPlan.rooms.map(r => r.id === roomId ? { ...r, name } : r),
    };
    updateFloorPlan(currentFloor, updated);
  };

  const handleExportPNG = () => {
    const svg = document.querySelector('.floor-plan-svg svg') as SVGSVGElement;
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    const img = new Image();
    img.onload = () => {
      canvas.width = 1600;
      canvas.height = 1200;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, 1600, 1200);
      const link = document.createElement('a');
      link.download = `floor-plan-floor-${currentFloor + 1}.png`;
      link.href = canvas.toDataURL();
      link.click();
    };
    img.src = 'data:image/svg+xml;base64,' + btoa(unescape(encodeURIComponent(svgData)));
  };

  const handleExportSVG = () => {
    const svg = document.querySelector('.floor-plan-svg svg') as SVGSVGElement;
    if (!svg) return;
    const svgData = new XMLSerializer().serializeToString(svg);
    const blob = new Blob([svgData], { type: 'image/svg+xml' });
    const link = document.createElement('a');
    link.download = `floor-plan-floor-${currentFloor + 1}.svg`;
    link.href = URL.createObjectURL(blob);
    link.click();
  };

  const selectedRoomData = currentPlan.rooms.find(r => r.id === selectedRoom);
  const totalArea = currentPlan.rooms.reduce((sum, r) => sum + r.width * r.height, 0);

  return (
    <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8 py-10">
      <div className="flex flex-wrap items-center justify-between gap-4 mb-6">
        <div>
          <div className="text-sm text-amber-600 font-medium mb-1">Step 4</div>
          <h1 className="text-3xl font-bold text-stone-900">2D Floor Plan</h1>
          <p className="text-stone-600 mt-1">
            {project?.name || 'Untitled'} · {plot.length_ft} × {plot.width_ft} ft · {houseType} · {plot.floors} floor{plot.floors > 1 ? 's' : ''}
          </p>
        </div>
        <div className="flex flex-wrap gap-2">
          <button
            onClick={() => setEditMode(!editMode)}
            className={`flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm transition-colors ${
              editMode ? 'bg-amber-600 text-white' : 'bg-white border border-stone-300 text-stone-700 hover:bg-stone-50'
            }`}
          >
            <Edit3 className="w-4 h-4" />
            {editMode ? 'Editing' : 'Edit Plan'}
          </button>
          {editMode && (
            <button onClick={handleReset} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
              <RotateCcw className="w-4 h-4" />
              Reset
            </button>
          )}
          <button onClick={() => { void generatePlans(); setEditMode(false); setSelectedRoom(null); }} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
            <RefreshCw className="w-4 h-4" />
            Regenerate
          </button>
          <button onClick={handleSave} disabled={saving} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50 disabled:opacity-60">
            <Save className="w-4 h-4" />
            {saving ? 'Saving…' : 'Save'}
          </button>
          <button onClick={handleExportPNG} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
            <Download className="w-4 h-4" />
            PNG
          </button>
          <button onClick={handleExportSVG} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-white border border-stone-300 text-stone-700 hover:bg-stone-50">
            <Download className="w-4 h-4" />
            SVG
          </button>
          <button onClick={() => navigate('/plan/3d')} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-stone-800 text-white hover:bg-stone-900">
            <Box className="w-4 h-4" />
            View 3D
          </button>
          <button onClick={() => navigate('/plan/cost')} className="flex items-center gap-2 px-4 py-2 rounded-lg font-medium text-sm bg-amber-600 text-white hover:bg-amber-700">
            <Calculator className="w-4 h-4" />
            Cost
          </button>
        </div>
      </div>

      {/* Floor tabs */}
      {floorPlans.length > 1 && (
        <div className="flex gap-2 mb-4">
          {floorPlans.map((_, i) => (
            <button
              key={i}
              onClick={() => setCurrentFloor(i)}
              className={`px-4 py-2 rounded-lg text-sm font-medium transition-colors ${
                currentFloor === i ? 'bg-amber-600 text-white' : 'bg-white border border-stone-300 text-stone-600 hover:bg-stone-50'
              }`}
            >
              {i === 0 ? 'Ground Floor' : i === 1 ? 'First Floor' : i === 2 ? 'Second Floor' : `Floor ${i + 1}`}
            </button>
          ))}
        </div>
      )}

      {loadNotice && (
        <div className="mb-4 bg-blue-50 border border-blue-200 text-blue-900 rounded-lg px-4 py-3 text-sm">{loadNotice}</div>
      )}
      {saveMsg && (
        <div role={saveMsg.ok ? 'status' : 'alert'} className={`mb-4 rounded-lg px-4 py-3 text-sm flex items-center gap-2 ${saveMsg.ok ? 'bg-green-50 border border-green-200 text-green-800' : 'bg-red-50 border border-red-200 text-red-800'}`}>
          {saveMsg.ok ? <Check className="w-4 h-4" /> : <AlertTriangle className="w-4 h-4" />}{saveMsg.text}
        </div>
      )}

      {/* Generation warnings */}
      {generationWarnings.length > 0 && (
        <div className="mb-4 bg-amber-50 border border-amber-300 rounded-lg p-4">
          <div className="flex items-start gap-2">
            <AlertTriangle className="w-5 h-5 text-amber-600 shrink-0 mt-0.5" />
            <div className="space-y-2">
              {generationWarnings.map((w, i) => (
                <div key={i}>
                  <p className="text-sm font-medium text-amber-800">{w.message}</p>
                  <ul className="mt-1 text-xs text-amber-700 list-disc list-inside space-y-0.5">
                    {w.suggestions.map((s, j) => <li key={j}>{s}</li>)}
                  </ul>
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      <div className="grid lg:grid-cols-4 gap-6">
        {/* Canvas */}
        <div className="lg:col-span-3">
          <div className="floor-plan-svg">
            <FloorPlanCanvas
              data={currentPlan}
              unit={plot.unit ?? 'ft'}
              selectedRoomId={selectedRoom}
              onSelectRoom={setSelectedRoom}
              editable={editMode}
              onRoomMove={handleRoomMove}
              onRoomResize={handleRoomResize}
              showFurniture={showFurniture}
              belowFootprint={currentFloor > 0 ? floorPlans[currentFloor - 1]?.footprint ?? null : null}
            />
            {editMsg && <div className="mt-2 text-sm bg-amber-50 border border-amber-300 text-amber-900 rounded-lg px-3 py-2">{editMsg}</div>}
          </div>
          <div className="mt-2 flex items-center gap-4 text-sm">
            <label className="flex items-center gap-2 text-stone-600">
              <input type="checkbox" checked={showFurniture} onChange={e => setShowFurniture(e.target.checked)} className="rounded" />
              Show furniture
            </label>
            <span className="text-stone-500">Total room area: {totalArea.toFixed(0)} sq ft</span>
          </div>
        </div>

        {/* Sidebar */}
        <div className="space-y-4">
          {selectedRoomData ? (
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <h3 className="font-semibold text-stone-900 mb-3">Selected Room</h3>
              <div className="space-y-3">
                <div>
                  <label className="text-xs text-stone-500">Room Name</label>
                  <input
                    type="text"
                    value={selectedRoomData.name}
                    onChange={e => handleRenameRoom(selectedRoomData.id, e.target.value)}
                    disabled={!editMode}
                    className="w-full px-2 py-1.5 border border-stone-300 rounded text-sm disabled:bg-stone-50"
                  />
                </div>
                <div className="grid grid-cols-2 gap-2 text-sm">
                  <div>
                    <span className="text-xs text-stone-500">Width</span>
                    <p className="font-medium">{selectedRoomData.width.toFixed(1)} ft</p>
                  </div>
                  <div>
                    <span className="text-xs text-stone-500">Height</span>
                    <p className="font-medium">{selectedRoomData.height.toFixed(1)} ft</p>
                  </div>
                  <div>
                    <span className="text-xs text-stone-500">Area</span>
                    <p className="font-medium">{(selectedRoomData.width * selectedRoomData.height).toFixed(0)} sq ft</p>
                  </div>
                  <div>
                    <span className="text-xs text-stone-500">Position</span>
                    <p className="font-medium">{selectedRoomData.x.toFixed(1)}, {selectedRoomData.y.toFixed(1)}</p>
                  </div>
                </div>
                {editMode && (
                  <button
                    onClick={() => handleRemoveRoom(selectedRoomData.id)}
                    className="w-full flex items-center justify-center gap-2 text-sm text-red-600 hover:bg-red-50 py-2 rounded-lg transition-colors"
                  >
                    <Trash2 className="w-4 h-4" />
                    Remove Room
                  </button>
                )}
              </div>
            </div>
          ) : (
            <div className="bg-white rounded-xl border border-stone-200 p-4">
              <h3 className="font-semibold text-stone-900 mb-2">Room List</h3>
              <p className="text-xs text-stone-500 mb-3">Click a room to see details</p>
              <div className="space-y-1 max-h-64 overflow-y-auto">
                {currentPlan.rooms.map(room => (
                  <button
                    key={room.id}
                    onClick={() => setSelectedRoom(room.id)}
                    className="w-full text-left px-3 py-2 rounded-lg text-sm hover:bg-stone-50 flex items-center justify-between"
                  >
                    <span className="text-stone-700">{room.name}</span>
                    <span className="text-xs text-stone-500">{room.width.toFixed(0)} × {room.height.toFixed(0)}'</span>
                  </button>
                ))}
              </div>
            </div>
          )}

          {editMode && (
            <button
              onClick={handleAddRoom}
              className="w-full flex items-center justify-center gap-2 bg-white border border-stone-300 text-stone-700 py-2.5 rounded-lg hover:bg-stone-50 transition-colors text-sm font-medium"
            >
              <Plus className="w-4 h-4" />
              Add Room
            </button>
          )}

          <RoomSummary floorPlans={floorPlans} currentFloor={currentFloor} requirements={requirements} />

          <div className="bg-white rounded-xl border border-stone-200 p-4">
            <h3 className="font-semibold text-stone-900 mb-2">Plan Summary</h3>
            <div className="space-y-1.5 text-sm">
              <div className="flex justify-between"><span className="text-stone-600">Plot:</span><span className="font-medium">{plot.length_ft} × {plot.width_ft} ft</span></div>
              <div className="flex justify-between"><span className="text-stone-600">Floor:</span><span className="font-medium">{currentFloor + 1} of {floorPlans.length}</span></div>
              <div className="flex justify-between"><span className="text-stone-600">Rooms:</span><span className="font-medium">{currentPlan.rooms.length}</span></div>
              <div className="flex justify-between"><span className="text-stone-600">Doors:</span><span className="font-medium">{currentPlan.doors.length}</span></div>
              <div className="flex justify-between"><span className="text-stone-600">Windows:</span><span className="font-medium">{currentPlan.windows.length}</span></div>
              <div className="flex justify-between pt-1 border-t border-stone-200"><span className="text-stone-600">Built-up:</span><span className="font-bold text-amber-700">{project?.builtup_area_sqft || 0} sq ft</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
}
