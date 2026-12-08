/**
 * Constrained editing. Every edit is validated against the permitted buildable
 * area, other rooms and minimum sizes BEFORE it is accepted, then walls/doors/
 * windows/furniture are re-derived from the new rooms so nothing dangles.
 */
import type { FloorPlanData, Room } from '@/types';
import { classifyBuilding, strategyFor, stdFor } from './catalog';
import { deriveGeometry } from './openings';
import { permittedRect, floorFootprintOf } from './validate';
import { overlapArea, rectInside, aspect } from './geom';
import { OPPOSITE, type Side } from './frame';

const G = 0.5;
const snap = (v: number) => Math.round(v / G) * G;

export interface EditResult { plan: FloorPlanData; error?: string; issues: string[] }

export function rebuildGeometry(plan: FloorPlanData, houseType: string): FloorPlanData {
  const fpR = floorFootprintOf({ ...plan, footprint: undefined });
  const frontWall = (plan.frontWall ?? 'south') as Side;
  const strat = strategyFor(classifyBuilding(houseType));
  const g = deriveGeometry(plan.rooms, fpR, frontWall, plan.floor ?? 0, strat);
  const stair = plan.rooms.find(r => r.type === 'staircase');
  return {
    ...plan, doors: g.doors, windows: g.windows, walls: g.walls, furniture: g.furniture, notes: g.notes,
    footprint: { x: fpR.x, y: fpR.y, width: fpR.w, height: fpR.h },
    stairRect: stair ? { x: stair.x, y: stair.y, width: stair.width, height: stair.height } : undefined,
  };
}

function circulationIssues(plan: FloorPlanData, g: ReturnType<typeof deriveGeometry>): string[] {
  return g.access.ok ? [] : g.access.reasons;
}

export function editRoom(
  plan: FloorPlanData, roomId: string, patch: { x?: number; y?: number; width?: number; height?: number },
  houseType: string, totalFloors: number,
): EditResult {
  const room = plan.rooms.find(r => r.id === roomId);
  if (!room) return { plan, error: 'Room not found.', issues: [] };
  if (room.type === 'staircase' && totalFloors > 1) return { plan, error: 'The staircase is shared by all floors and cannot be moved or resized.', issues: [] };
  const next: Room = {
    ...room,
    x: snap(patch.x ?? room.x), y: snap(patch.y ?? room.y),
    width: snap(patch.width ?? room.width), height: snap(patch.height ?? room.height),
  };
  const rect = { x: next.x, y: next.y, w: next.width, h: next.height };
  if (!(next.width > 0 && next.height > 0)) return { plan, error: 'Room dimensions must be positive.', issues: [] };
  if (!rectInside(rect, { x: permittedRect(plan).x, y: permittedRect(plan).y, w: permittedRect(plan).w, h: permittedRect(plan).h }, 1e-6)) {
    return { plan, error: 'That would move the room outside the permitted buildable area.', issues: [] };
  }
  if (next.type !== 'corridor') {
    const std = stdFor(next.type, /master/i.test(next.name));
    if (Math.min(next.width, next.height) < std.minDim - 1e-6) return { plan, error: `${next.name} cannot be narrower than ${std.minDim} ft.`, issues: [] };
    if (next.width * next.height < std.minArea - 1e-6) return { plan, error: `${next.name} cannot be smaller than ${std.minArea} sq ft.`, issues: [] };
    if (next.width * next.height > std.maxArea + 1e-6) return { plan, error: `${next.name} cannot be larger than ${std.maxArea} sq ft.`, issues: [] };
    if (aspect(next.width, next.height) > std.maxAspect + 0.05) return { plan, error: `${next.name} would become too elongated.`, issues: [] };
  }
  for (const o of plan.rooms) {
    if (o.id === roomId) continue;
    if (overlapArea(rect, { x: o.x, y: o.y, w: o.width, h: o.height }) > 0.01) return { plan, error: `That would overlap ${o.name}.`, issues: [] };
  }
  const rooms = plan.rooms.map(r => (r.id === roomId ? next : r));
  const rebuilt = rebuildGeometry({ ...plan, rooms }, houseType);
  const g = deriveGeometry(rooms, floorFootprintOf(rebuilt), (plan.frontWall ?? 'south') as Side, plan.floor ?? 0, strategyFor(classifyBuilding(houseType)));
  return { plan: rebuilt, issues: circulationIssues(plan, g) };
}

export function removeRoom(plan: FloorPlanData, roomId: string, houseType: string): EditResult {
  const rooms = plan.rooms.filter(r => r.id !== roomId);
  if (!rooms.length) return { plan, error: 'A floor needs at least one room.', issues: [] };
  return { plan: rebuildGeometry({ ...plan, rooms }, houseType), issues: [] };
}

/** Add a user-requested room in the first free spot that fits inside the permitted area. */
export function addRoom(plan: FloorPlanData, type: string, name: string, houseType: string): EditResult {
  const std = stdFor(type);
  const permit = permittedRect(plan);
  const w0 = Math.max(std.minDim, Math.ceil(Math.sqrt(std.minArea * 1.1) / G) * G);
  const h0 = Math.max(std.minDim, Math.ceil((std.minArea * 1.1) / w0 / G) * G);
  const others = plan.rooms.map(o => ({ x: o.x, y: o.y, w: o.width, h: o.height }));
  for (const [w, h] of [[w0, h0], [h0, w0]]) {
    for (let y = permit.y; y + h <= permit.y + permit.h + 1e-6; y += G) {
      for (let x = permit.x; x + w <= permit.x + permit.w + 1e-6; x += G) {
        const r = { x, y, w, h };
        if (others.some(o => overlapArea(r, o) > 0.01)) continue;
        const room: Room = { id: `new${Date.now().toString(36)}`, name, type, floor: plan.floor ?? 0, x, y, width: w, height: h, color: std.color, zone: std.zone };
        return { plan: rebuildGeometry({ ...plan, rooms: [...plan.rooms, room] }, houseType), issues: [] };
      }
    }
  }
  return { plan, error: 'There is no free space inside the buildable area for another room.', issues: [] };
}

export { OPPOSITE };
