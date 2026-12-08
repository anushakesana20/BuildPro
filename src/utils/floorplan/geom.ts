import type { Side, Rect } from './frame';

/** Axis-aligned room used by the frame-agnostic geometry code (any frame; y grows "down"). */
export interface GRoom { id: string; type: string; x: number; y: number; w: number; h: number; name: string }

export const EPS = 1e-6;

export interface Shared {
  /** Wall of `a` that faces `b`, and the wall of `b` that faces `a`. */
  sideA: Side; sideB: Side;
  /** Coordinate interval of the shared wall along its axis. */
  lo: number; hi: number; len: number;
  axis: 'x' | 'y';
}

/** Shared wall segment between two rectangles that touch along an edge (null if none). */
export function sharedWall(a: GRoom, b: GRoom): Shared | null {
  if (Math.abs(a.x + a.w - b.x) < EPS) {
    const lo = Math.max(a.y, b.y), hi = Math.min(a.y + a.h, b.y + b.h);
    if (hi - lo > EPS) return { sideA: 'east', sideB: 'west', lo, hi, len: hi - lo, axis: 'y' };
  }
  if (Math.abs(b.x + b.w - a.x) < EPS) {
    const lo = Math.max(a.y, b.y), hi = Math.min(a.y + a.h, b.y + b.h);
    if (hi - lo > EPS) return { sideA: 'west', sideB: 'east', lo, hi, len: hi - lo, axis: 'y' };
  }
  if (Math.abs(a.y + a.h - b.y) < EPS) {
    const lo = Math.max(a.x, b.x), hi = Math.min(a.x + a.w, b.x + b.w);
    if (hi - lo > EPS) return { sideA: 'south', sideB: 'north', lo, hi, len: hi - lo, axis: 'x' };
  }
  if (Math.abs(b.y + b.h - a.y) < EPS) {
    const lo = Math.max(a.x, b.x), hi = Math.min(a.x + a.w, b.x + b.w);
    if (hi - lo > EPS) return { sideA: 'north', sideB: 'south', lo, hi, len: hi - lo, axis: 'x' };
  }
  return null;
}

export interface ExtEdge { side: Side; lo: number; hi: number; len: number }

/** Parts of a room's perimeter that coincide with the boundary of the footprint rectangle. */
export function exteriorEdges(r: GRoom, fp: Rect): ExtEdge[] {
  const out: ExtEdge[] = [];
  if (Math.abs(r.y - fp.y) < EPS) out.push({ side: 'north', lo: r.x, hi: r.x + r.w, len: r.w });
  if (Math.abs(r.y + r.h - (fp.y + fp.h)) < EPS) out.push({ side: 'south', lo: r.x, hi: r.x + r.w, len: r.w });
  if (Math.abs(r.x - fp.x) < EPS) out.push({ side: 'west', lo: r.y, hi: r.y + r.h, len: r.h });
  if (Math.abs(r.x + r.w - (fp.x + fp.w)) < EPS) out.push({ side: 'east', lo: r.y, hi: r.y + r.h, len: r.h });
  return out;
}

export function overlapArea(a: { x: number; y: number; w: number; h: number }, b: { x: number; y: number; w: number; h: number }): number {
  const ox = Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x);
  const oy = Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y);
  return ox > 0 && oy > 0 ? ox * oy : 0;
}

export function rectInside(r: { x: number; y: number; w: number; h: number }, outer: { x: number; y: number; w: number; h: number }, tol = 1e-6): boolean {
  return r.x >= outer.x - tol && r.y >= outer.y - tol &&
    r.x + r.w <= outer.x + outer.w + tol && r.y + r.h <= outer.y + outer.h + tol;
}

export const aspect = (w: number, h: number) => Math.max(w, h) / Math.max(1e-9, Math.min(w, h));
