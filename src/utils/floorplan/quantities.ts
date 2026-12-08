/**
 * Quantity take-off from the SAME plan geometry that is drawn in 2D and 3D.
 * Wall lengths/thicknesses come from plan.walls, openings from plan.doors /
 * plan.windows, floor areas from plan.rooms.
 */
import type { FloorPlanData } from '@/types';

export const STOREY_HEIGHT = 10; // ft floor-to-floor (also used by the 3D viewer)
export const DOOR_HEIGHT = 7;

export interface PlanQuantities {
  floors: number;
  grossArea: number;           // sq ft, all floors
  floorTileArea: number;       // sq ft incl. 10% wastage
  wallVolume: number;          // cu ft of masonry after deducting openings
  wallFaceArea: number;        // sq ft of plastered/painted wall faces (both sides) after openings
  bricks: number;              // pieces incl. 5% wastage
  paintLitres: number;
  exteriorWallLength: number;
  interiorWallLength: number;
  doorCount: number;
  windowCount: number;
}

const BRICKS_PER_CUFT = 14;  // modular brick with 10 mm mortar joints
const PAINT_SQFT_PER_LITRE = 50; // two coats

export function calculatePlanQuantities(plans: FloorPlanData[]): PlanQuantities | null {
  const v2 = plans.filter(p => p.version === 2 && p.walls);
  if (!v2.length || v2.length !== plans.length) return null;
  let gross = 0, tiles = 0, vol = 0, faces = 0, ext = 0, int = 0, doors = 0, wins = 0;
  for (const p of plans) {
    const byId = new Map(p.rooms.map(r => [r.id, r] as const));
    gross += p.metrics?.grossArea ?? p.rooms.reduce((s, r) => s + r.width * r.height, 0);
    tiles += p.rooms.filter(r => !r.openToSky).reduce((s, r) => s + r.width * r.height, 0);
    const wallLen = (w: { x1: number; y1: number; x2: number; y2: number }) => Math.abs(w.x2 - w.x1) + Math.abs(w.y2 - w.y1);
    for (const w of p.walls ?? []) {
      if (w.kind === 'railing') continue;
      const l = wallLen(w);
      vol += l * STOREY_HEIGHT * w.thickness;
      faces += l * STOREY_HEIGHT * 2;
      if (w.kind === 'exterior') ext += l; else int += l;
    }
    // deduct openings (thickness depends on whether the door sits in an exterior or interior wall)
    for (const d of p.doors) {
      const room = byId.get(d.roomId); if (!room || d.kind === 'opening') { if (d.kind === 'opening') { vol -= 4 * DOOR_HEIGHT * 0.375; faces -= 4 * DOOR_HEIGHT * 2; } continue; }
      const t = d.connectsTo === 'outside' ? 0.75 : 0.375;
      const w = d.width ?? 3;
      vol -= w * DOOR_HEIGHT * t; faces -= w * DOOR_HEIGHT * 2; doors++;
    }
    for (const win of p.windows) {
      const h = win.height ?? 4;
      vol -= win.width * h * 0.75; faces -= win.width * h * 2; wins++;
    }
  }
  faces += gross; // ceilings
  vol = Math.max(0, vol); faces = Math.max(0, faces);
  return {
    floors: plans.length, grossArea: Math.round(gross), floorTileArea: Math.round(tiles * 1.1),
    wallVolume: Math.round(vol), wallFaceArea: Math.round(faces),
    bricks: Math.round(vol * BRICKS_PER_CUFT * 1.05), paintLitres: Math.round(faces / PAINT_SQFT_PER_LITRE),
    exteriorWallLength: Math.round(ext), interiorWallLength: Math.round(int), doorCount: doors, windowCount: wins,
  };
}

/** Gross built-up area for the project, from real geometry when available. */
export function builtUpAreaFromPlans(plans: FloorPlanData[]): number | null {
  if (!plans.length || plans.some(p => p.version !== 2)) return null;
  return Math.round(plans.reduce((s, p) => s + (p.metrics?.grossArea ?? p.rooms.reduce((a, r) => a + r.width * r.height, 0)), 0));
}
