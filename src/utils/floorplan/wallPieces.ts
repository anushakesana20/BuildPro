/**
 * Splits each wall of a plan into solid runs and opening gaps. Used by BOTH the
 * 2D canvas and the 3D viewer so doors/windows are cut into exactly the same
 * places in both views.
 */
import type { FloorPlanData, Wall } from '@/types';
import { openingGeom, doorWidth } from './openings';
import { DOOR_HEIGHT, STOREY_HEIGHT } from './quantities';

export interface Gap { a: number; b: number; kind: 'door' | 'window' | 'opening'; sill: number; head: number; id: string }
export interface WallPiece {
  wall: Wall;
  axis: 'x' | 'y';
  /** Coordinate of the centre line on the perpendicular axis. */
  c: number;
  /** Start / end along the axis. */
  a: number; b: number;
  gaps: Gap[];
  /** Full-height solid runs between gaps. */
  solid: [number, number][];
}

export function wallPieces(plan: FloorPlanData): WallPiece[] {
  const byId = new Map(plan.rooms.map(r => [r.id, r] as const));
  const out: WallPiece[] = [];
  for (const w of plan.walls ?? []) {
    const axis: 'x' | 'y' = Math.abs(w.y2 - w.y1) < 1e-9 ? 'x' : 'y';
    const c = axis === 'x' ? w.y1 : w.x1;
    const a = axis === 'x' ? Math.min(w.x1, w.x2) : Math.min(w.y1, w.y2);
    const b = axis === 'x' ? Math.max(w.x1, w.x2) : Math.max(w.y1, w.y2);
    const gaps: Gap[] = [];
    const consider = (g: ReturnType<typeof openingGeom>, kind: Gap['kind'], sill: number, head: number, id: string) => {
      if (g.axis !== axis) return;
      const lineC = axis === 'x' ? g.cy : g.cx;
      if (Math.abs(lineC - c) > 1e-3) return;
      if (g.lo < a - 1e-3 || g.hi > b + 1e-3) return;
      gaps.push({ a: g.lo, b: g.hi, kind, sill, head, id });
    };
    for (const d of plan.doors) {
      const room = byId.get(d.roomId); if (!room) continue;
      consider(openingGeom(room, d.wall, d.position, doorWidth(d)), d.kind === 'opening' ? 'opening' : 'door', 0, DOOR_HEIGHT, d.id);
    }
    for (const win of plan.windows) {
      const room = byId.get(win.roomId); if (!room) continue;
      const sill = win.sill ?? 3, h = win.height ?? 4;
      consider(openingGeom(room, win.wall, win.position, win.width), 'window', sill, Math.min(STOREY_HEIGHT - 0.5, sill + h), win.id);
    }
    gaps.sort((p, q) => p.a - q.a);
    const solid: [number, number][] = [];
    let cur = a;
    for (const g of gaps) { if (g.a > cur + 1e-6) solid.push([cur, g.a]); cur = Math.max(cur, g.b); }
    if (b > cur + 1e-6) solid.push([cur, b]);
    out.push({ wall: w, axis, c, a, b, gaps, solid });
  }
  return out;
}
