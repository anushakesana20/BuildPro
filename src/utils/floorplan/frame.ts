/**
 * COORDINATE FRAMES — the only place where coordinate conversion happens.
 *
 *  PLOT frame (canonical, stored in FloorPlanData, used by 2D, 3D and cost code)
 *    origin = plot north-west corner, +x east, +y south, feet, north is up.
 *    plotLength = east-west extent (x), plotWidth = north-south extent (y).
 *
 *  BUILDABLE-LOCAL frame
 *    same axes as the plot frame, origin moved to the buildable rectangle's
 *    north-west corner:  local = plot - (buildable.x, buildable.y).
 *
 *  SOLVER frame (road aligned, used only inside the solver)
 *    origin = front-left corner of the buildable rectangle as seen standing on
 *    the road and looking into the plot.  u runs left -> right across the
 *    frontage, v runs from the road inward (front v=0, rear v=depth).
 *    In the solver, rectangles use x=u, y=v, so the front is the "north" (y min)
 *    edge of the solver plane.
 *
 *  Setbacks are always defined relative to the road:
 *    front = plot edge facing the road, rear = opposite edge,
 *    left/right = as seen from the road looking toward the plot.
 */
import type { PlotDetails } from '@/types';

export type Side = 'north' | 'south' | 'east' | 'west';

export interface Rect { x: number; y: number; w: number; h: number }

export const WALL_EXT = 0.75; // 9 inch external wall (ft)
export const WALL_INT = 0.375; // 4.5 inch internal wall (ft)

export const OPPOSITE: Record<Side, Side> = { north: 'south', south: 'north', east: 'west', west: 'east' };

export interface PlotFrame {
  plotLength: number;
  plotWidth: number;
  road: Side;
  frontWall: Side;
  setbacks: { front: number; rear: number; left: number; right: number };
  /** Permitted building rectangle in PLOT coordinates (outer wall faces must stay inside). */
  buildable: { x: number; y: number; width: number; height: number };
  /** Solver-frame extents of the buildable rectangle. */
  frontage: number;
  depth: number;
  /** Convert a solver-frame rectangle (x=u,y=v) into a plot-frame rectangle. */
  solverToPlot(r: Rect): Rect;
  /** Convert a plot-frame rectangle into the solver frame. */
  plotToSolver(r: Rect): Rect;
  /** Convert a point in solver coordinates to plot coordinates (for compass tests). */
  solverPointToPlot(u: number, v: number): { x: number; y: number };
}

export function parseRoad(dir: string | undefined): Side {
  const d = (dir ?? 'South').toLowerCase();
  if (d.startsWith('n')) return 'north';
  if (d.startsWith('e')) return 'east';
  if (d.startsWith('w')) return 'west';
  return 'south';
}

function sb(v: number | undefined, fallback: number): number {
  return typeof v === 'number' && Number.isFinite(v) && v >= 0 ? v : fallback;
}

/** Setbacks, falling back to the project defaults only when a value is missing (0 is respected). */
export function resolveSetbacks(plot: PlotDetails) {
  return {
    front: sb(plot.frontSetback, 5),
    rear: sb(plot.rearSetback, 3),
    left: sb(plot.leftSetback, 3),
    right: sb(plot.rightSetback, 3),
  };
}

export function buildPlotFrame(plot: PlotDetails): PlotFrame {
  const road = parseRoad(plot.roadDirection);
  const s = resolveSetbacks(plot);
  const L = plot.length_ft;
  const W = plot.width_ft;

  // Map road-relative setbacks onto compass sides.
  const side: Record<Side, number> = { north: 0, south: 0, east: 0, west: 0 };
  switch (road) {
    case 'south': side.south = s.front; side.north = s.rear; side.west = s.left; side.east = s.right; break;
    case 'north': side.north = s.front; side.south = s.rear; side.east = s.left; side.west = s.right; break;
    case 'east': side.east = s.front; side.west = s.rear; side.south = s.left; side.north = s.right; break;
    case 'west': side.west = s.front; side.east = s.rear; side.north = s.left; side.south = s.right; break;
  }
  const bx = side.west;
  const by = side.north;
  const bw = Math.max(0, L - side.west - side.east);
  const bh = Math.max(0, W - side.north - side.south);
  const alongX = road === 'north' || road === 'south';
  const frontage = alongX ? bw : bh;
  const depth = alongX ? bh : bw;

  const solverToPlot = (r: Rect): Rect => {
    switch (road) {
      case 'south': return { x: bx + r.x, y: by + bh - r.y - r.h, w: r.w, h: r.h };
      case 'north': return { x: bx + bw - r.x - r.w, y: by + r.y, w: r.w, h: r.h };
      case 'east': return { x: bx + bw - r.y - r.h, y: by + bh - r.x - r.w, w: r.h, h: r.w };
      case 'west': return { x: bx + r.y, y: by + r.x, w: r.h, h: r.w };
    }
  };
  const plotToSolver = (r: Rect): Rect => {
    switch (road) {
      case 'south': return { x: r.x - bx, y: by + bh - r.y - r.h, w: r.w, h: r.h };
      case 'north': return { x: bx + bw - r.x - r.w, y: r.y - by, w: r.w, h: r.h };
      case 'east': return { x: by + bh - r.y - r.h, y: bx + bw - r.x - r.w, w: r.h, h: r.w };
      case 'west': return { x: r.y - by, y: r.x - bx, w: r.h, h: r.w };
    }
  };
  const solverPointToPlot = (u: number, v: number) => {
    const q = solverToPlot({ x: u, y: v, w: 0, h: 0 });
    return { x: q.x, y: q.y };
  };

  return {
    plotLength: L, plotWidth: W, road, frontWall: road, setbacks: s,
    buildable: { x: bx, y: by, width: bw, height: bh },
    frontage, depth, solverToPlot, plotToSolver, solverPointToPlot,
  };
}

/** Plot -> buildable-local (documented helper; the buildable-local frame is not stored anywhere). */
export function plotToBuildableLocal(frame: PlotFrame, p: { x: number; y: number }) {
  return { x: p.x - frame.buildable.x, y: p.y - frame.buildable.y };
}
export function buildableLocalToPlot(frame: PlotFrame, p: { x: number; y: number }) {
  return { x: p.x + frame.buildable.x, y: p.y + frame.buildable.y };
}

/** Compass octant of a plot point relative to a centre (north = up). */
export function octantOf(p: { x: number; y: number }, c: { x: number; y: number }): string {
  const dx = p.x - c.x;
  const dy = p.y - c.y; // +y is south
  const r = Math.hypot(dx, dy);
  if (r < 1e-6) return 'C';
  const ang = (Math.atan2(-dy, dx) * 180) / Math.PI; // 0=east, 90=north
  const a = (ang + 360) % 360;
  const names = ['E', 'NE', 'N', 'NW', 'W', 'SW', 'S', 'SE'];
  return names[Math.round(a / 45) % 8];
}

/** Buildable area in sq ft, honouring zero setbacks. */
export function buildableAreaOf(plot: PlotDetails): number {
  const f = buildPlotFrame(plot);
  return f.buildable.width * f.buildable.height;
}
