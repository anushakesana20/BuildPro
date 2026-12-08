/**
 * Derives walls, doors, windows and furniture from the room rectangles.
 * Everything here works in the PLOT frame and is a pure function of
 * (rooms, footprint, access graph) — the 2D renderer, the 3D renderer and the
 * quantity take-off all consume the output, so they cannot disagree.
 */
import type { Door, Window, Wall, FurnitureItem, Room } from '@/types';
import type { Rect, Side } from './frame';
import { WALL_EXT, WALL_INT } from './frame';
import { sharedWall, exteriorEdges, overlapArea, rectInside, EPS, type GRoom } from './geom';
import { doorWidthFor, type Strategy } from './catalog';
import { analyzeAccess, type AccessResult } from './access';

export const toG = (r: Room): GRoom => ({ id: r.id, type: r.type, name: r.name, x: r.x, y: r.y, w: r.width, h: r.height });

const axisOf = (s: Side): 'x' | 'y' => (s === 'north' || s === 'south' ? 'x' : 'y');

// ---------------------------------------------------------------------------
// Walls
// ---------------------------------------------------------------------------
export function deriveWalls(rooms: Room[], frontWall: Side | undefined): Wall[] {
  const walls: Wall[] = [];
  const xs = [...new Set(rooms.flatMap(r => [r.x, r.x + r.width].map(v => +v.toFixed(4))))].sort((a, b) => a - b);
  const ys = [...new Set(rooms.flatMap(r => [r.y, r.y + r.height].map(v => +v.toFixed(4))))].sort((a, b) => a - b);
  const at = (x: number, y: number) => rooms.find(r => x > r.x + EPS && x < r.x + r.width - EPS && y > r.y + EPS && y < r.y + r.height - EPS) ?? null;
  type Seg = { a: number; b: number; kind: Wall['kind'] };
  const classify = (A: Room | null, B: Room | null, outsideSide: Side): Wall['kind'] | null => {
    if (!A && !B) return null;
    if (A && B) return A.id === B.id ? null : 'interior';
    const r = (A ?? B)!;
    if (r.type === 'parking' && outsideSide === frontWall) return null; // open car porch
    if (r.type === 'balcony') return 'railing';
    return 'exterior';
  };
  const push = (axis: 'x' | 'y', c: number, segs: Seg[]) => {
    const merged: Seg[] = [];
    for (const s of segs) {
      const last = merged[merged.length - 1];
      if (last && last.kind === s.kind && Math.abs(last.b - s.a) < EPS) last.b = s.b; else merged.push({ ...s });
    }
    for (const s of merged) {
      const t = s.kind === 'exterior' ? WALL_EXT : s.kind === 'railing' ? 0.2 : WALL_INT;
      walls.push(axis === 'x'
        ? { id: `w${walls.length + 1}`, x1: s.a, y1: c, x2: s.b, y2: c, thickness: t, kind: s.kind }
        : { id: `w${walls.length + 1}`, x1: c, y1: s.a, x2: c, y2: s.b, thickness: t, kind: s.kind });
    }
  };
  for (const x of xs) {
    const segs: Seg[] = [];
    for (let i = 0; i < ys.length - 1; i++) {
      const my = (ys[i] + ys[i + 1]) / 2;
      const L = at(x - 1e-3, my), R = at(x + 1e-3, my);
      const k = classify(L, R, L ? 'east' : 'west');
      if (k) segs.push({ a: ys[i], b: ys[i + 1], kind: k });
    }
    push('y', x, segs);
  }
  for (const y of ys) {
    const segs: Seg[] = [];
    for (let i = 0; i < xs.length - 1; i++) {
      const mx = (xs[i] + xs[i + 1]) / 2;
      const T = at(mx, y - 1e-3), B = at(mx, y + 1e-3);
      const k = classify(T, B, T ? 'south' : 'north');
      if (k) segs.push({ a: xs[i], b: xs[i + 1], kind: k });
    }
    push('x', y, segs);
  }
  return walls;
}

// ---------------------------------------------------------------------------
// Door / window geometry helpers (shared by 2D, 3D, validation)
// ---------------------------------------------------------------------------
export interface OpeningGeom {
  /** Centre of the opening on the wall centre-line (plot coordinates). */
  cx: number; cy: number;
  /** Axis of the wall the opening is cut into. */
  axis: 'x' | 'y';
  /** Interval along that axis. */
  lo: number; hi: number;
}

export function openingGeom(room: Room, wall: Side, position: number, width: number): OpeningGeom {
  if (wall === 'north' || wall === 'south') {
    const cx = room.x + room.width * position;
    const cy = wall === 'north' ? room.y : room.y + room.height;
    return { cx, cy, axis: 'x', lo: cx - width / 2, hi: cx + width / 2 };
  }
  const cy = room.y + room.height * position;
  const cx = wall === 'west' ? room.x : room.x + room.width;
  return { cx, cy, axis: 'y', lo: cy - width / 2, hi: cy + width / 2 };
}

export function doorWidth(d: Door): number { return d.width ?? 3; }

// ---------------------------------------------------------------------------
// Doors
// ---------------------------------------------------------------------------
export function buildDoors(
  rooms: Room[], access: AccessResult, footprint: Rect,
): Door[] {
  const doors: Door[] = [];
  const byId = new Map(rooms.map(r => [r.id, r] as const));
  const used = new Map<string, [number, number][]>();
  const lineKey = (axis: 'x' | 'y', c: number) => `${axis}:${c.toFixed(3)}`;
  const free = (key: string, lo: number, hi: number) => !(used.get(key) ?? []).some(([a, b]) => lo < b + 0.25 && hi > a - 0.25);
  const take = (key: string, lo: number, hi: number) => { const l = used.get(key) ?? []; l.push([lo, hi]); used.set(key, l); };

  const place = (segLo: number, segHi: number, w: number, key: string, prefer: number): number | null => {
    const mn = segLo + 0.45 + w / 2, mx = segHi - 0.45 - w / 2;
    if (mx < mn - EPS) return null;
    const cands = [prefer, (mn + mx) / 2, mn, mx, mn + (mx - mn) * 0.25, mn + (mx - mn) * 0.75];
    for (const c0 of cands) {
      const c = Math.min(mx, Math.max(mn, c0));
      if (free(key, c - w / 2, c + w / 2)) return c;
    }
    return null;
  };

  const add = (owner: Room, other: Room | null, side: Side, segLo: number, segHi: number, kind: Door['kind'], w: number, opensIntoOther: boolean, nearEnd = false) => {
    const lineC = axisOf(side) === 'x' ? (side === 'north' ? owner.y : owner.y + owner.height) : (side === 'west' ? owner.x : owner.x + owner.width);
    const key = lineKey(axisOf(side), lineC);
    const mid = nearEnd ? segLo + 0.45 + w / 2 + 0.5 : (segLo + segHi) / 2;
    const c = place(segLo, segHi, w, key, mid);
    if (c === null) return;
    take(key, c - w / 2, c + w / 2);
    const ownLo = axisOf(side) === 'x' ? owner.x : owner.y;
    const ownLen = axisOf(side) === 'x' ? owner.width : owner.height;
    const pos = (c - ownLo) / ownLen;
    const hinge: 'start' | 'end' = c - segLo < segHi - c ? 'start' : 'end';
    doors.push({
      id: `d${doors.length + 1}`, roomId: owner.id, wall: side, position: pos, swing: 'in-right', kind, width: w,
      connectsTo: other ? other.id : 'outside', opensInto: kind === 'opening' ? undefined : opensIntoOther && other ? other.id : owner.id, hinge,
    });
  };

  for (const e of access.edges) {
    const child = byId.get(e.child)!;
    if (e.parent === 'outside') {
      const ext = exteriorEdges(toG(child) as GRoom, { x: footprint.x, y: footprint.y, w: footprint.w, h: footprint.h });
      const want = access.entranceSide ?? ext[0]?.side;
      const edge = ext.find(x => x.side === want) ?? ext.sort((a, b) => b.len - a.len)[0];
      if (edge) add(child, null, edge.side, edge.lo, edge.hi, 'main', child.type === 'corridor' ? 3 : 3.5, false, edge.len < 15);
      continue;
    }
    const parent = byId.get(e.parent)!;
    const s = sharedWall(toG(child), toG(parent));
    if (!s) continue;
    const kind: Door['kind'] = e.kind === 'opening' ? 'opening' : e.kind;
    const w = kind === 'opening' ? 4 : doorWidthFor(child.type, parent.type);
    const tiny = child.width * child.height < 48 && child.type !== 'kitchen';
    add(child, parent, s.sideA, s.lo, s.hi, kind, w, tiny);
  }
  return doors;
}

// ---------------------------------------------------------------------------
// Windows
// ---------------------------------------------------------------------------
const WINDOW_W: Record<string, number> = {
  living: 4.5, dining: 4, kitchen: 3.5, bedroom: 4, guest: 4, study: 3.5, family: 4.5, bathroom: 2, utility: 2.5, staircase: 3, store: 2.5, pooja: 2, balcony: 0,
};

export function buildWindows(rooms: Room[], doors: Door[], footprint: Rect, frontWall: Side | undefined, windowScale = 1): Window[] {
  const wins: Window[] = [];
  const fp = footprint;
  for (const room of rooms) {
    if (room.type === 'corridor' || room.type === 'parking' || room.type === 'balcony') continue;
    const base = (WINDOW_W[room.type] ?? 3) * (['living', 'dining', 'family', 'bedroom', 'guest'].includes(room.type) ? windowScale : 1);
    let edges = exteriorEdges(toG(room), fp).sort((a, b) => b.len - a.len);
    if (!edges.length) continue;
    const multi = ['living', 'bedroom', 'family', 'guest', 'dining', 'kitchen'].includes(room.type);
    edges = multi ? edges : edges.slice(0, 1);
    for (const e of edges) {
      const ex = doors.filter(d => d.roomId === room.id && d.wall === e.side).map(d => {
        const g = openingGeom(room, d.wall, d.position, doorWidth(d));
        return [g.lo - 0.6, g.hi + 0.6] as [number, number];
      });
      // doors cut from the neighbouring room into the same wall do not apply (exterior edges have none)
      const n = e.len >= 15 ? 2 : 1;
      for (let k = 0; k < n; k++) {
        const centre = n === 1 ? (e.lo + e.hi) / 2 : e.lo + e.len * (k === 0 ? 0.28 : 0.72);
        let w = 0, cpos: number | undefined;
        for (const cw of [base, 3.5, 3, 2.5, 2]) {
          const ww = Math.min(cw, base, e.len - 1.6);
          if (ww < 1.8) continue;
          const trial: number[] = [centre];
          for (let o = 0.5; o <= e.len; o += 0.5) trial.push(centre + o, centre - o);
          const found = trial.find(c => c - ww / 2 >= e.lo + 0.8 - 1e-9 && c + ww / 2 <= e.hi - 0.8 + 1e-9 && !ex.some(([a, b]) => c - ww / 2 < b && c + ww / 2 > a));
          if (found !== undefined) { w = ww; cpos = found; break; }
        }
        if (cpos === undefined) continue;
        const ownLo = axisOf(e.side) === 'x' ? room.x : room.y;
        const ownLen = axisOf(e.side) === 'x' ? room.width : room.height;
        const bath = room.type === 'bathroom';
        wins.push({
          id: `w${wins.length + 1}`, roomId: room.id, wall: e.side, position: (cpos - ownLo) / ownLen, width: w,
          sill: bath ? 5.5 : 3, height: bath ? 1.5 : room.type === 'kitchen' ? 3.5 : 4,
        });
        ex.push([cpos - w / 2 - 0.4, cpos + w / 2 + 0.4]);
      }
    }
  }
  void frontWall;
  return wins;
}

// ---------------------------------------------------------------------------
// Furniture
// ---------------------------------------------------------------------------
interface Spec { type: string; w: number; d: number; tall?: boolean; essential?: boolean }

const INSET = 0.45; // wall half-thickness + clearance

function overlaps(a: Rect, b: Rect): boolean {
  return overlapArea({ x: a.x, y: a.y, w: a.w, h: a.h }, { x: b.x, y: b.y, w: b.w, h: b.h }) > 0.02;
}

interface Placed { rect: Rect; side: Side }

export function buildFurniture(rooms: Room[], doors: Door[], windows: Window[]): { items: FurnitureItem[]; notes: string[] } {
  const items: FurnitureItem[] = [];
  const notes: string[] = [];
  let fid = 0;
  const byId = new Map(rooms.map(r => [r.id, r] as const));

  for (const room of rooms) {
    const inner: Rect = { x: room.x + INSET, y: room.y + INSET, w: room.width - 2 * INSET, h: room.height - 2 * INSET };
    if (inner.w < 2 || inner.h < 2) continue;

    // exclusion zones: door swings / clearances and window spans (for tall items)
    const zones: Rect[] = [];
    const winSpans: { side: Side; lo: number; hi: number }[] = [];
    for (const d of doors) {
      const other = d.connectsTo && d.connectsTo !== 'outside' ? byId.get(d.connectsTo) : undefined;
      const owner = byId.get(d.roomId);
      if (!owner) continue;
      const involvesRoom = d.roomId === room.id || other?.id === room.id;
      if (!involvesRoom) continue;
      const g = openingGeom(owner, d.wall, d.position, doorWidth(d));
      const w = doorWidth(d);
      // side of this room that carries the door
      const side: Side = d.roomId === room.id ? d.wall : (d.wall === 'north' ? 'south' : d.wall === 'south' ? 'north' : d.wall === 'east' ? 'west' : 'east');
      const swingsHere = d.opensInto === room.id;
      const depth = d.kind === 'opening' ? 1 : swingsHere ? w + 0.3 : 2.6;
      if (side === 'north') zones.push({ x: g.lo - 0.2, y: room.y, w: w + 0.4, h: depth + INSET });
      if (side === 'south') zones.push({ x: g.lo - 0.2, y: room.y + room.height - depth - INSET, w: w + 0.4, h: depth + INSET });
      if (side === 'west') zones.push({ x: room.x, y: g.lo - 0.2, w: depth + INSET, h: w + 0.4 });
      if (side === 'east') zones.push({ x: room.x + room.width - depth - INSET, y: g.lo - 0.2, w: depth + INSET, h: w + 0.4 });
    }
    for (const win of windows) {
      if (win.roomId !== room.id) continue;
      const g = openingGeom(room, win.wall, win.position, win.width);
      winSpans.push({ side: win.wall, lo: g.lo - 0.3, hi: g.hi + 0.3 });
    }

    const placed: Placed[] = [];
    const doorCentres = zones.map(z => ({ x: z.x + z.w / 2, y: z.y + z.h / 2 }));

    const candidates = (w: number, d: number): { rect: Rect; side: Side; along: number }[] => {
      const out: { rect: Rect; side: Side; along: number }[] = [];
      const stepX = Math.max(0.5, (inner.w - w) / 12), stepY = Math.max(0.5, (inner.h - d) / 12);
      void stepX; void stepY;
      for (let a = 0; a <= inner.w - w + EPS; a += 0.5) {
        out.push({ rect: { x: inner.x + a, y: inner.y, w, h: d }, side: 'north', along: a + w / 2 });
        out.push({ rect: { x: inner.x + a, y: inner.y + inner.h - d, w, h: d }, side: 'south', along: a + w / 2 });
      }
      for (let a = 0; a <= inner.h - w + EPS; a += 0.5) {
        out.push({ rect: { x: inner.x, y: inner.y + a, w: d, h: w }, side: 'west', along: a + w / 2 });
        out.push({ rect: { x: inner.x + inner.w - d, y: inner.y + a, w: d, h: w }, side: 'east', along: a + w / 2 });
      }
      return out;
    };
    const blockedByWindow = (c: { rect: Rect; side: Side }) => winSpans.some(s => {
      if (s.side !== c.side) return false;
      const lo = s.side === 'north' || s.side === 'south' ? c.rect.x : c.rect.y;
      const hi = s.side === 'north' || s.side === 'south' ? c.rect.x + c.rect.w : c.rect.y + c.rect.h;
      return lo < s.hi && hi > s.lo;
    });
    const free = (r: Rect) => rectInside(r, inner, 1e-6) && !zones.some(z => overlaps(r, z)) && !placed.some(p => overlaps(r, p.rect));

    const put = (spec: Spec, opts: { prefer?: Side[]; avoid?: Side; center?: boolean; farFromDoor?: boolean; wallLenFirst?: boolean } = {}): Placed | null => {
      let best: { c: { rect: Rect; side: Side; along: number }; s: number } | null = null;
      for (const orient of [0, 1]) {
        const w = orient ? spec.d : spec.w, d = orient ? spec.w : spec.d;
        if (orient && spec.w === spec.d) continue;
        for (const c of candidates(w, d)) {
          if (!free(c.rect)) continue;
          if (spec.tall && blockedByWindow(c)) continue;
          let s = 0;
          const pi = opts.prefer ? opts.prefer.indexOf(c.side) : -1;
          if (opts.prefer) s += pi >= 0 ? (opts.prefer.length - pi) * 2 : 0;
          if (opts.avoid && c.side === opts.avoid) s -= 3;
          const wallLen = c.side === 'north' || c.side === 'south' ? inner.w : inner.h;
          if (opts.center) s -= Math.abs(c.along - wallLen / 2 - (c.side === 'north' || c.side === 'south' ? 0 : 0)) * 0.12 * 1;
          if (opts.farFromDoor && doorCentres.length) {
            const cx = c.rect.x + c.rect.w / 2, cy = c.rect.y + c.rect.h / 2;
            s += Math.min(...doorCentres.map(p => Math.hypot(p.x - cx, p.y - cy))) * 0.15;
          }
          if (!best || s > best.s + 1e-9) best = { c, s };
        }
      }
      if (!best) { if (spec.essential) notes.push(`Could not place ${spec.type} in ${room.name}.`); return null; }
      const pl: Placed = { rect: best.c.rect, side: best.c.side };
      placed.push(pl);
      items.push({ id: `f${++fid}`, roomId: room.id, type: spec.type, x: pl.rect.x, y: pl.rect.y, width: pl.rect.w, height: pl.rect.h });
      return pl;
    };
    const opposite = (s: Side): Side => (s === 'north' ? 'south' : s === 'south' ? 'north' : s === 'east' ? 'west' : 'east');

    switch (room.type) {
      case 'bedroom': case 'guest': {
        const big = Math.min(inner.w, inner.h) >= 10;
        const bed = put({ type: 'bed', w: big ? 5.5 : 4.5, d: 6.5, essential: true }, { center: true, farFromDoor: true });
        put({ type: 'wardrobe', w: 4, d: 2, tall: true, essential: true }, { prefer: bed ? [opposite(bed.side)] : undefined, farFromDoor: false });
        break;
      }
      case 'living': case 'family': {
        const sofa = put({ type: 'sofa', w: 6.5, d: 2.8, essential: true }, { center: true, farFromDoor: true });
        put({ type: 'tv-unit', w: 4, d: 1.3 }, { prefer: sofa ? [opposite(sofa.side)] : undefined, center: true });
        if (room.type === 'living' && Math.min(inner.w, inner.h) >= 10) put({ type: 'coffee-table', w: 3, d: 1.8 }, { center: true });
        break;
      }
      case 'dining': {
        const t = { x: room.x + room.width / 2 - 2.5, y: room.y + room.height / 2 - 1.5, w: 5, h: 3 };
        if (inner.w >= 5.6 && inner.h >= 3.6 && free(t)) {
          placed.push({ rect: t, side: 'north' });
          items.push({ id: `f${++fid}`, roomId: room.id, type: 'dining-table', x: t.x, y: t.y, width: t.w, height: t.h });
        } else if (!put({ type: 'dining-table', w: 4.5, d: 2.8, essential: true }, { center: true })) { /* noted */ }
        break;
      }
      case 'kitchen': {
        let ok: Placed | null = null;
        for (const len of [10, 9, 8, 7, 6, 5]) {
          ok = put({ type: 'counter', w: Math.min(len, Math.max(inner.w, inner.h) - 0.1), d: 2, essential: false }, { farFromDoor: true });
          if (ok) break;
        }
        if (!ok) { notes.push(`Could not place the counter in ${room.name}.`); break; }
        const r = ok.rect;
        const horiz = r.w >= r.h;
        const L = horiz ? r.w : r.h;
        const sub = (type: string, frac: number, ww: number, hh: number) => {
          const along = L * frac - ww / 2;
          const rr: Rect = horiz ? { x: r.x + along, y: r.y + 0.2, w: ww, h: Math.min(hh, r.h - 0.4) } : { x: r.x + 0.2, y: r.y + along, w: Math.min(hh, r.w - 0.4), h: ww };
          items.push({ id: `f${++fid}`, roomId: room.id, type, x: rr.x, y: rr.y, width: rr.w, height: rr.h });
        };
        sub('sink', 0.28, 2.2, 1.6);
        sub('stove', 0.72, 2, 1.6);
        put({ type: 'fridge', w: 2.5, d: 2.5, tall: true }, { avoid: ok.side });
        break;
      }
      case 'bathroom': {
        const sh = put({ type: 'shower', w: 3, d: 3, essential: true }, { farFromDoor: true });
        put({ type: 'wc', w: 1.6, d: 2.4, essential: true }, { avoid: sh?.side, farFromDoor: true });
        put({ type: 'wash-basin', w: 1.7, d: 1.4, essential: true }, { farFromDoor: false });
        break;
      }
      case 'study': {
        const dsk = put({ type: 'desk', w: 4, d: 2, essential: true }, { center: true, farFromDoor: true });
        put({ type: 'bookshelf', w: 3, d: 1, tall: true }, { avoid: dsk?.side });
        break;
      }
      case 'pooja': put({ type: 'altar', w: Math.min(2.5, inner.w), d: 1.2, essential: true }, { farFromDoor: true }); break;
      case 'store': put({ type: 'shelf', w: Math.min(6, Math.max(inner.w, inner.h)), d: 1.4, tall: true }, { farFromDoor: true }); break;
      case 'utility': put({ type: 'washing-machine', w: 2.2, d: 2.2 }, { farFromDoor: true }); put({ type: 'wash-sink', w: 2, d: 1.5 }); break;
      case 'parking': {
        const carL = 15, carW = 7.5;
        const along = room.height >= room.width;
        const w = along ? carW : carL, h = along ? carL : carW;
        if (room.width - 1 >= w && room.height - 0.5 >= h) {
          const x = room.x + (room.width - w) / 2;
          const y = along ? room.y + room.height - h - 0.5 : room.y + (room.height - h) / 2;
          items.push({ id: `f${++fid}`, roomId: room.id, type: 'car', x, y, width: w, height: h });
        } else notes.push(`A car does not fit in ${room.name}.`);
        break;
      }
      case 'staircase': {
        items.push({ id: `f${++fid}`, roomId: room.id, type: 'steps', x: inner.x, y: inner.y, width: inner.w, height: inner.h });
        break;
      }
      default: break;
    }
  }
  return { items, notes };
}

// ---------------------------------------------------------------------------
// One call that derives everything from the room rectangles
// ---------------------------------------------------------------------------
export interface DerivedGeometry {
  doors: Door[]; windows: Window[]; walls: Wall[]; furniture: FurnitureItem[]; notes: string[]; access: AccessResult;
}

export function deriveGeometry(
  rooms: Room[], footprint: Rect, frontWall: Side, floorIndex: number, strat: Strategy,
): DerivedGeometry {
  const access = analyzeAccess(rooms.map(toG), {
    footprint, frontSide: frontWall, floorIndex, entry: floorIndex === 0 ? 'outside' : 'stair', strat,
  });
  const doors = buildDoors(rooms, access, footprint);
  const windows = buildWindows(rooms, doors, footprint, frontWall, strat.windowScale);
  const walls = deriveWalls(rooms, frontWall);
  const { items, notes } = buildFurniture(rooms, doors, windows);
  return { doors, windows, walls, furniture: items, notes, access };
}
