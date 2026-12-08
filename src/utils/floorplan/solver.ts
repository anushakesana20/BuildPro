/**
 * Deterministic constraint-based floor-plan solver.
 *
 * MODEL
 *   A floor is a rectangle W x H tiled EXACTLY by "strips" (bands across the
 *   frontage, stacked from the road inward). Each strip is filled completely by
 *   a sequence of rooms (or one passage). Because every strip is filled to its
 *   full length, there is no wasted interior space by construction — surplus
 *   area can only appear as an explicit, penalised circulation passage.
 *
 * SEARCH (all deterministic, no randomness)
 *   1. footprint candidates (W,H)           from the room programme + buildable area
 *   2. strip structure (#strips, passage)   from the depth
 *   3. room -> strip assignment             DFS with depth/area pruning
 *   4. strip thickness                      bounded water-filling to total H
 *   5. room lengths inside each strip       bounded water-filling to total W
 *   6. room order inside strips             first-improvement hill climbing
 *   Every candidate is checked against HARD constraints (size ranges, aspect,
 *   exterior wall for habitable rooms, parking on the front, door-graph
 *   connectivity, bathroom access, entrance); failures are counted for the
 *   explanation shown to the user when nothing fits.
 *
 * WHY NOT OR-TOOLS CP-SAT?  The problem is tiny (<= ~15 rooms per floor) and
 * must run synchronously in the browser. CP-SAT is a native/WASM library of
 * many MB with no maintained browser build; this search finds the optimum of
 * the modelled space in milliseconds with zero new runtime dependencies.
 */
import { buildPlotFrame, octantOf, type PlotFrame, type Rect, type Side } from './frame';
import {
  stdFor, adjacencyWeight, VASTU, HABITABLE, type RoomStd, type Strategy,
} from './catalog';
import { analyzeAccess, type AccessResult } from './access';
import { sharedWall, exteriorEdges, aspect, type GRoom } from './geom';

export const GRID = 0.5;
const ceilG = (v: number) => Math.ceil(v / GRID - 1e-9) * GRID;
const floorG = (v: number) => Math.floor(v / GRID + 1e-9) * GRID;
const roundG = (v: number) => Math.round(v / GRID) * GRID;
const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

export interface RoomItem {
  id: string; type: string; name: string; floor: number; std: RoomStd; master: boolean;
  /** Stair only: fixed length across the strip (upper floors copy the ground floor). */
  fixedLen?: number;
  /** Stair only: keep at the 'start' (left) or 'end' (right) of its strip. */
  pinEnd?: 'start' | 'end';
  /** Composite item: two small rooms stacked one behind the other in one column of a strip. */
  parts?: [RoomItem, RoomItem];
}

export interface FloorProgram {
  floorIndex: number;
  items: RoomItem[];
  entry: 'outside' | 'stair';
}

export interface StripDef { v: number; t: number; passage: boolean }

export interface SolvedFloor {
  floorIndex: number;
  /** Footprint (centre-line rectangle) in the buildable-offset solver frame. */
  footprint: Rect;
  rooms: GRoom[];
  strips: StripDef[];
  access: AccessResult;
  score: number;
  stairEnd?: 'start' | 'end';
  stairStrip?: number;
}

export interface SolveStats { reasons: Map<string, number>; evaluated: number; leaves?: number; debug?: { W: number; H: number; score: number; rooms: GRoom[]; strips: StripDef[] }[] }

export interface SolveParams {
  frame: PlotFrame;
  strat: Strategy;
  vastu: boolean;
  programs: FloorProgram[];
  margin?: number;
}

// ---------------------------------------------------------------------------
// Numeric helpers
// ---------------------------------------------------------------------------

/** minimise sum (x_i-ideal_i)^2/s_i  s.t. sum x_i = total, lo<=x<=hi (bisection on the multiplier). */
export function fillToSum(lo: number[], hi: number[], ideal: number[], total: number): number[] | null {
  const n = lo.length;
  let sl = 0, sh = 0;
  for (let i = 0; i < n; i++) { sl += lo[i]; sh += hi[i]; }
  if (total < sl - 1e-7 || total > sh + 1e-7) return null;
  const f = (lam: number) => {
    let s = 0;
    for (let i = 0; i < n; i++) s += clamp(ideal[i] + lam * Math.max(ideal[i], 1), lo[i], hi[i]);
    return s;
  };
  let a = -100, b = 100;
  for (let k = 0; k < 60; k++) { const m = (a + b) / 2; if (f(m) < total) a = m; else b = m; }
  const lam = (a + b) / 2;
  return lo.map((_, i) => clamp(ideal[i] + lam * Math.max(ideal[i], 1), lo[i], hi[i]));
}

/** Round to the 0.5 ft grid keeping the exact sum (largest-remainder). Bounds must be grid aligned. */
export function roundToGrid(x: number[], total: number): number[] {
  const base = x.map(v => Math.floor(v / GRID + 1e-9));
  const need = Math.round(total / GRID) - base.reduce((a, b) => a + b, 0);
  const order = x.map((v, i) => ({ i, f: v / GRID - base[i] })).sort((a, b) => b.f - a.f || a.i - b.i);
  for (let k = 0; k < need && k < order.length; k++) base[order[k].i] += 1;
  return base.map(v => v * GRID);
}

function depthRange(it: RoomItem): [number, number] {
  if (it.parts) {
    const [a, b] = it.parts.map(depthRange);
    return [a[0] + b[0], a[1] + b[1]];
  }
  const s = it.std;
  return [ceilG(Math.max(s.minDim, s.minDepth ?? 0)), floorG(s.maxDepth)];
}

/** Thickness range (ft) of a passage strip. Courtyard houses widen it on the ground floor (set per solve). */
let PASS = { lo: 3.5, hi: 5, id: 4 };
const stackCache = new Map<string, { lo: number; hi: number; ideal: number; tA: number } | null>();

function stackRange(it: RoomItem, t: number, W: number) {
  const key = `${it.id}|${t}|${W}`;
  if (stackCache.has(key)) return stackCache.get(key)!;
  const [a, b] = it.parts!;
  const [al, ah] = depthRange(a), [bl, bh] = depthRange(b);
  let best: { lo: number; hi: number; ideal: number; tA: number } | null = null;
  let bestGap = Infinity;
  for (let tA = al; tA <= ah + 1e-9; tA += GRID) {
    const tB = t - tA;
    if (tB < bl - 1e-9 || tB > bh + 1e-9) continue;
    const ra = lenRange(a, tA, W), rb = lenRange(b, tB, W);
    if (!ra || !rb) continue;
    const lo = Math.max(ra.lo, rb.lo), hi = Math.min(ra.hi, rb.hi);
    if (lo > hi + 1e-9) continue;
    const ideal = clamp((ra.ideal + rb.ideal) / 2, lo, hi);
    const gap = Math.abs(ra.ideal - rb.ideal) + 0.2 * Math.abs(ideal - ra.ideal) + 0.2 * Math.abs(ideal - rb.ideal);
    if (gap < bestGap) { bestGap = gap; best = { lo, hi, ideal, tA }; }
  }
  stackCache.set(key, best);
  return best;
}

function lenRange(it: RoomItem, t: number, W: number): { lo: number; hi: number; ideal: number } | null {
  if (it.parts) return stackRange(it, t, W);
  const s = it.std;
  let lo = Math.max(s.minDim, s.minWidth ?? 0, s.minArea / t, t / s.maxAspect);
  // a car needs 16 ft along one axis: either the depth (t) or the width across the frontage
  if (it.type === 'parking' && t < 16) lo = Math.max(lo, 16);
  let hi = Math.min(W, s.maxArea / t, t * s.maxAspect);
  if (it.fixedLen != null) { lo = hi = it.fixedLen; }
  lo = ceilG(lo); hi = floorG(hi);
  if (lo > hi + 1e-9) return null;
  const ideal = clamp(s.idealArea / t, lo, hi);
  return { lo, hi, ideal };
}

// ---------------------------------------------------------------------------
// Layout evaluation
// ---------------------------------------------------------------------------

interface EvalCtx {
  P: SolveParams;
  /** solver-frame origin of the floor's local rectangle inside the buildable frame */
  origin: { u: number; v: number };
  W: number;
  stats: SolveStats;
  footprintCentre: { x: number; y: number };
  /** Edge of the local plane that faces the road: 'north' (strips across the frontage) or 'west' (transposed). */
  frontSide?: Side;
  transposed?: boolean;
}

interface Evald { score: number; rooms: GRoom[]; access: AccessResult; violations: number }

const bump = (st: SolveStats, key: string) => st.reasons.set(key, (st.reasons.get(key) ?? 0) + 1);

/** Fill strips and score. `order[j]` are the items of the j-th ROOM strip; passageAt = position in strips[] of the passage, or -1. */
function evaluate(
  ctx: EvalCtx, prog: FloorProgram, strips: StripDef[], order: RoomItem[][], hasStairOut = false,
): Evald | null {
  const { W, stats, P } = ctx;
  ctx.stats.evaluated++;
  const H = strips.reduce((a, s) => a + s.t, 0);
  const rooms: GRoom[] = [];
  const itemOf = new Map<string, RoomItem>();
  let rs = 0;
  for (let si = 0; si < strips.length; si++) {
    const st = strips[si];
    if (st.passage) {
      rooms.push({ id: `corr-${prog.floorIndex}-${si}`, type: 'corridor', name: 'Passage', x: 0, y: st.v, w: W, h: st.t });
      continue;
    }
    const items = order[rs++];
    const rs_ = items.map(it => lenRange(it, st.t, W));
    if (rs_.some(r => r === null)) { bump(stats, (prog.floorIndex > 0 ? '[upper] ' : '') + 'a room cannot reach its minimum size in its strip'); return null; }
    const lo = rs_.map(r => r!.lo), hi = rs_.map(r => r!.hi), id = rs_.map(r => r!.ideal);
    // pinned stair: keep it at an end of the strip with its fixed length
    const fill = fillToSum(lo, hi, id, W);
    if (!fill) { bump(stats, (prog.floorIndex > 0 ? '[upper] ' : '') + 'strip cannot be filled exactly with the rooms assigned to it'); return null; }
    const lens = roundToGrid(fill, W);
    for (let k = 0; k < lens.length; k++) if (lens[k] < lo[k] - 1e-9 || lens[k] > hi[k] + 1e-9) { bump(stats, (prog.floorIndex > 0 ? '[upper] ' : '') + 'grid rounding broke a size limit'); return null; }
    let x = 0;
    items.forEach((it, k) => {
      if (it.parts) {
        const sr = stackRange(it, st.t, W)!;
        const [a, b] = it.parts;
        rooms.push({ id: a.id, type: a.type, name: a.name, x, y: st.v, w: lens[k], h: sr.tA });
        rooms.push({ id: b.id, type: b.type, name: b.name, x, y: st.v + sr.tA, w: lens[k], h: st.t - sr.tA });
        itemOf.set(a.id, a); itemOf.set(b.id, b);
      } else {
        rooms.push({ id: it.id, type: it.type, name: it.name, x, y: st.v, w: lens[k], h: st.t });
        itemOf.set(it.id, it);
      }
      x += lens[k];
    });
  }

  const fp: Rect = { x: 0, y: 0, w: W, h: H };
  let score = 0;
  let violations = 0;

  // ---- hard: parking on the front edge, exterior walls for habitable rooms
  for (const r of rooms) {
    const it = itemOf.get(r.id);
    if (!it) continue;
    const ext = exteriorEdges(r, fp);
    const extLen = ext.reduce((a, e) => a + e.len, 0);
    if (r.type === 'parking') {
      const front = ext.find(e => e.side === (ctx.frontSide ?? 'north'));
      if (!front || front.len < 9.5) { bump(stats, (prog.floorIndex > 0 ? '[upper] ' : '') + 'parking is not on the road frontage'); return null; }
    }
    if (it.std.exterior === 'hard' && extLen < 4) { bump(stats, (prog.floorIndex > 0 ? '[upper] ' : '') + 'a habitable room has no exterior wall for light/ventilation'); violations++; score -= 10; }
    if (it.std.exterior === 'soft' && extLen < 2.5) score -= r.type === 'bathroom' ? 0.5 : 0.35;
  }

  // ---- access graph (hard)
  const access = analyzeAccess(rooms, {
    footprint: fp, frontSide: ctx.frontSide ?? 'north', floorIndex: prog.floorIndex, entry: prog.entry, strat: P.strat,
  });
  if (!access.ok) {
    bump(stats, (prog.floorIndex > 0 ? '[upper] ' : '') + (access.reasons[0] ?? 'access failed').replace(/"[^"]*"/g, 'a room'));
    const n = Math.max(1, access.reasons.length);
    return { score: score - 12 * n - violations * 0, rooms, access, violations: violations + n };
  }
  score -= access.penalty;
  void hasStairOut;

  // ---- sizes, proportions, circulation
  let circ = 0;
  for (const r of rooms) {
    const area = r.w * r.h;
    if (r.type === 'corridor') { circ += area; continue; }
    const it = itemOf.get(r.id)!;
    const ideal = it.std.idealArea;
    const rel = (area - ideal) / Math.max(1, ideal);
    const wgt = r.type === 'bedroom' || r.type === 'living' || r.type === 'kitchen' ? 1.2 : r.type === 'staircase' ? 0.2 : 0.7;
    score -= wgt * rel * rel * 3.2;
    const ar = aspect(r.w, r.h);
    const pref = r.type === 'bathroom' || r.type === 'store' || r.type === 'utility' || r.type === 'balcony' || r.type === 'parking' ? 2.0 : 1.45;
    if (ar > pref) score -= (ar - pref) * (ar - pref) * 0.9;
  }
  score -= P.strat.passageWeight * circ;
  if (circ > 0.2 * W * H) score -= 2;

  // ---- adjacency (soft)
  const live = rooms.filter(r => r.type !== 'corridor');
  for (let i = 0; i < rooms.length; i++) {
    for (let j = i + 1; j < rooms.length; j++) {
      const s = sharedWall(rooms[i], rooms[j]);
      if (!s || s.len < 3) continue;
      score += adjacencyWeight(rooms[i].type, rooms[j].type) * Math.min(1, s.len / 6);
    }
  }

  // ---- zoning
  const H_ = Math.max(H, 1e-6);
  for (const r of live) {
    const vc = ctx.transposed ? (r.x + r.w / 2) / Math.max(W, 1e-6) : (r.y + r.h / 2) / H_;
    if (r.type === 'bedroom' && prog.floorIndex === 0 && prog.entry === 'outside') score += P.strat.bedroomsRearBonus * vc;
    if (r.type === 'living' && prog.entry === 'outside') {
      const front = exteriorEdges(r, fp).find(e => e.side === (ctx.frontSide ?? 'north'));
      score += front && front.len >= 5 ? 1.6 : -0.8;
    }
  }
  if (P.strat.poojaNearEntrance && access.entranceId) {
    const ent = rooms.find(r => r.id === access.entranceId);
    const pj = rooms.find(r => r.type === 'pooja');
    if (ent && pj && sharedWall(ent, pj)) score += P.strat.poojaNearEntrance;
  }
  if (P.strat.stairNearEntrance && prog.entry === 'outside') {
    const ent = rooms.find(r => r.id === access.entranceId);
    const st = rooms.find(r => r.type === 'staircase');
    if (ent && st && sharedWall(ent, st)) score += P.strat.stairNearEntrance;
    if (st && P.strat.separateUpperEntrance && exteriorEdges(st, fp).length) score += 0.8;
  }
  score += 0.6 * access.attachedBaths;

  // ---- house-type strategies: open plan (modern) and central hall (traditional)
  if (P.strat.openPlan || P.strat.livingHub) {
    const lv = rooms.find(r => r.type === 'living');
    if (lv) {
      const dn = rooms.find(r => r.type === 'dining'), kt = rooms.find(r => r.type === 'kitchen');
      if (P.strat.openPlan) {
        const sd = dn ? sharedWall(lv, dn) : null;
        if (sd && sd.len >= 8) score += P.strat.openPlan * 0.9;
        else if (sd && sd.len >= 5) score += P.strat.openPlan * 0.45;
        if (kt && ((dn && sharedWall(dn, kt)) || sharedWall(lv, kt))) score += P.strat.openPlan * 0.5;
        if (!dn && kt && sharedWall(lv, kt)) score += P.strat.openPlan * 0.4;
        const fr = exteriorEdges(lv, fp).reduce((a, e) => a + e.len, 0);
        score += P.strat.openPlan * 0.05 * Math.min(fr, 24);   // living with more glazing
      }
      if (P.strat.livingHub) {
        const n = rooms.filter(r => r.id !== lv.id && r.type !== 'corridor' && r.type !== 'parking' && (sharedWall(lv, r)?.len ?? 0) >= 3.9).length;
        score += P.strat.livingHub * 0.5 * Math.min(n, 4);
        const corr = rooms.some(r => r.type === 'corridor');
        if (corr) score -= P.strat.livingHub * 0.8;      // hall-centric plans avoid a separate passage
      }
    }
  }

  // ---- footprint shape
  const far = aspect(W, H);
  if (far > 1.7) score -= (far - 1.7) * (far - 1.7) * 1.5;

  // ---- Vastu (soft, plot compass directions)
  if (P.vastu) {
    for (const r of live) {
      const it = itemOf.get(r.id)!;
      const key = r.type === 'bedroom' && it.master ? 'master' : r.type;
      const prefs = VASTU[key];
      if (!prefs) continue;
      const c = ctx.transposed
        ? P.frame.solverPointToPlot(ctx.origin.u + r.y + r.h / 2, ctx.origin.v + r.x + r.w / 2)
        : P.frame.solverPointToPlot(ctx.origin.u + r.x + r.w / 2, ctx.origin.v + r.y + r.h / 2);
      if (prefs.includes(octantOf(c, ctx.footprintCentre))) score += 0.9 * P.strat.vastuWeight;
    }
  }
  void live;
  return { score, rooms, access, violations };
}

const STACKABLE = new Set(['bathroom', 'store', 'utility', 'pooja']);
function canStack(a: RoomItem, b: RoomItem): boolean {
  if (a.pinEnd || b.pinEnd || a.type === 'staircase' || b.type === 'staircase') return false;
  const ok = (x: RoomItem, y: RoomItem) => STACKABLE.has(x.type) && (STACKABLE.has(y.type) || (y.type === 'kitchen' && (x.type === 'store' || x.type === 'utility')));
  return ok(a, b) || ok(b, a);
}
function makeStack(a: RoomItem, b: RoomItem): RoomItem {
  const sa = a.std, sb = b.std;
  return {
    id: `stack:${a.id}+${b.id}`, type: 'stack', name: `${a.name}/${b.name}`, floor: a.floor, master: false, parts: [a, b],
    std: {
      minArea: sa.minArea + sb.minArea, idealArea: sa.idealArea + sb.idealArea, maxArea: sa.maxArea + sb.maxArea,
      minDim: Math.max(sa.minDim, sb.minDim), maxAspect: 99, maxDepth: sa.maxDepth + sb.maxDepth,
      zone: 'service', pref: (sa.pref + sb.pref) / 2, tol: Math.max(sa.tol, sb.tol) + 0.1, exterior: 'none', color: '#f5f5f4',
    },
  };
}
/** Item lists to search: the plain list plus every single stack of two compatible small rooms. */
function itemVariants(items: RoomItem[]): RoomItem[][] {
  const out: RoomItem[][] = [items];
  for (let i = 0; i < items.length; i++) for (let j = i + 1; j < items.length; j++) {
    if (!canStack(items[i], items[j])) continue;
    const rest = items.filter((_, k) => k !== i && k !== j);
    out.push([...rest, makeStack(items[i], items[j])]);
    out.push([...rest, makeStack(items[j], items[i])]); // reversed front/back order
  }
  // A bathroom stacked with a small lobby: the lobby is circulation (not a room) that links the
  // bedrooms beside it, which lets a bathroom fit between rooms in a narrow strip.
  for (const b of items) {
    if (b.type !== 'bathroom') continue;
    const lobby: RoomItem = { id: `lobby:${b.id}`, type: 'corridor', name: 'Lobby', floor: b.floor, std: stdFor('corridor'), master: false };
    const rest = items.filter(x => x !== b);
    out.push([...rest, makeStack(b, lobby)]);
    out.push([...rest, makeStack(lobby, b)]);
  }
  return out;
}

// ---------------------------------------------------------------------------
// Assignment enumeration
// ---------------------------------------------------------------------------

function allowedStrips(it: RoomItem, m: number, anyStrip = false): number[] {
  if (it.type === 'parking') return [0];
  const s = it.std;
  const res: number[] = [];
  for (let j = 0; j < m; j++) if (anyStrip || Math.abs((j + 0.5) / m - s.pref) <= s.tol + 1e-9) res.push(j);
  if (!res.length) {
    let bj = 0, bd = 9;
    for (let j = 0; j < m; j++) { const d = Math.abs((j + 0.5) / m - s.pref); if (d < bd) { bd = d; bj = j; } }
    res.push(bj);
  }
  return res.sort((a, b) => Math.abs((a + 0.5) / m - s.pref) - Math.abs((b + 0.5) / m - s.pref));
}

/** Transposed plans: every strip is a front-to-back column, so any room may sit in any column. */
function allowedAny(it: RoomItem, m: number): number[] {
  const all = Array.from({ length: m }, (_, j) => j);
  return all.sort((a, b) => Math.abs((a + 0.5) / m - it.std.pref) - Math.abs((b + 0.5) / m - it.std.pref));
}

const BASE_ORDER = ['parking', 'living', 'guest', 'pooja', 'family', 'staircase', 'dining', 'kitchen', 'utility', 'store', 'bedroom', 'study', 'bathroom', 'balcony'];
const rank = (t: string) => { const i = BASE_ORDER.indexOf(t); return i < 0 ? 99 : i; };

function defaultOrder(items: RoomItem[]): RoomItem[] {
  const arr = [...items].sort((a, b) => rank(a.type) - rank(b.type) || a.id.localeCompare(b.id));
  const start = arr.filter(i => i.pinEnd === 'start'), end = arr.filter(i => i.pinEnd === 'end');
  const mid = arr.filter(i => !i.pinEnd);
  return [...start, ...mid, ...end];
}

/** Exact feasible thickness range of a strip on the 0.5 ft grid (null if no thickness works). */
const feasCache = new Map<string, [number, number] | null>();
function feasibleT(g: RoomItem[], W: number, force?: number): [number, number] | null {
  const key = g.map(i => i.id).sort().join('+') + `|${W}|${force ?? ''}`;
  const hit = feasCache.get(key);
  if (hit !== undefined) return hit;
  const r = feasibleTRaw(g, W, force);
  if (feasCache.size > 200000) feasCache.clear();
  feasCache.set(key, r);
  return r;
}
function feasibleTRaw(g: RoomItem[], W: number, force?: number): [number, number] | null {
  let l = 0, h = 99;
  for (const it of g) { const [a, b] = depthRange(it); l = Math.max(l, a); h = Math.min(h, b); }
  if (force !== undefined) { if (force < l - 1e-9 || force > h + 1e-9) return null; l = h = force; }
  let tmin = -1, tmax = -1;
  for (let t = l; t <= h + 1e-9; t += GRID) {
    let sl = 0, sh = 0, ok = true;
    for (const it of g) {
      const r = lenRange(it, t, W);
      if (!r) { ok = false; break; }
      sl += r.lo; sh += r.hi;
    }
    if (ok && sl <= W + 1e-9 && sh >= W - 1e-9) { if (tmin < 0) tmin = t; tmax = t; }
  }
  return tmin < 0 ? null : [tmin, tmax];
}

/** Derive strip thicknesses for a given assignment so that they sum exactly to H. */
function thicknessFor(groups: RoomItem[][], passages: number[], W: number, H: number, pin?: Pin): number[] | null {
  const lo: number[] = [], hi: number[] = [], id: number[] = [];
  for (let gi = 0; gi < groups.length; gi++) {
    const g = groups[gi];
    const r = feasibleT(g, W, pin && pin.j === gi ? pin.t : undefined);
    if (!r) return null;
    let area = 0;
    for (const it of g) area += it.std.idealArea;
    lo.push(r[0]); hi.push(r[1]); id.push(clamp(area / W, r[0], r[1]));
  }
  const all = { lo: [...lo], hi: [...hi], id: [...id] };
  for (let k = 0; k < passages.length; k++) { all.lo.push(PASS.lo); all.hi.push(PASS.hi); all.id.push(PASS.id); }
  const t = fillToSum(all.lo, all.hi, all.id, H);
  if (!t) return null;
  return roundToGrid(t, H);
}

interface Cand { order: RoomItem[][]; strips: StripDef[]; score: number; ev: Evald; v0?: number }

/** Upper floors: the room-strip `j` is pinned to thickness `t` (the stair strip) and must start at ground-relative `vs`. */
interface Pin { j: number; t: number; vs: number; Hg: number }

function makeStrips(t: number[], m: number, passageAfter: number): StripDef[] {
  // t = room-strip thicknesses (m) followed by passage thickness (if any)
  const strips: StripDef[] = [];
  let v = 0;
  for (let j = 0; j < m; j++) {
    strips.push({ v, t: t[j], passage: false }); v += t[j];
    if (j === passageAfter) { strips.push({ v, t: t[m], passage: true }); v += t[m]; }
  }
  return strips;
}

function searchStructure(
  ctx: EvalCtx, prog: FloorProgram, H: number, m: number, passageAfter: number, topK: number, pin?: Pin, leafCap = LEAF_CAP_DEFAULT,
): Cand[] {
  const items = prog.items;
  const allowed = items.map(it => (pin && it.type === 'staircase' ? [pin.j] : ctx.transposed ? allowedAny(it, m) : allowedStrips(it, m, !!pin)));
  const idxs = items.map((_, i) => i).sort((a, b) => allowed[a].length - allowed[b].length || 0);
  const W = ctx.W;
  const passageT = passageAfter >= 0 ? 1 : 0;
  // per strip running sums for necessary-condition pruning
  const dLo = new Array(m).fill(0), dHi = new Array(m).fill(99);
  if (pin) { dLo[pin.j] = pin.t; dHi[pin.j] = pin.t; }
  const sMinA = new Array(m).fill(0), sMaxA = new Array(m).fill(0);
  const sInvAsp = new Array(m).fill(0), sAsp = new Array(m).fill(0), sMinDim = new Array(m).fill(0);
  const groups: RoomItem[][] = Array.from({ length: m }, () => []);
  const found: Cand[] = [];
  let leaves = 0;
  const LEAF_CAP = leafCap;

  // `full` bounds (fill capacity) are only valid once every room of the strip is known;
  // partial bounds use only conditions that can never relax when rooms are added.
  const stripBounds = (j: number, full: boolean): [number, number] => {
    if (!groups[j].length) return [0, 99];
    let lo = Math.max(dLo[j], sMinA[j] / W);
    let hi = Math.min(dHi[j], W / sInvAsp[j]);
    if (full) { lo = Math.max(lo, W / sAsp[j]); hi = Math.min(hi, sMaxA[j] / W); }
    return [lo, hi];
  };

  const consider = () => {
    const t = thicknessFor(groups, passageAfter >= 0 ? [0] : [], W, H, pin);
    if (!t) { bump(ctx.stats, 'no strip thickness satisfies every room in the strip'); return; }
    const strips = makeStrips(t, m, passageAfter);
    let v0: number | undefined;
    if (pin) {
      const roomStrips = strips.filter(x => !x.passage);
      const stairV = roomStrips[pin.j].v;
      v0 = pin.vs - stairV;
      if (v0 < -1e-9 || v0 + H > pin.Hg + 1e-9) { bump(ctx.stats, 'upper floor would not sit on the floor below'); return; }
    }
    const order = groups.map(g => defaultOrder(g));
    const ev = evaluate(ctx, prog, strips, order);
    if (ev) { found.push({ order, strips, score: ev.score, ev, v0 }); return; }
    // The default left-to-right order can leave a room without a permitted door (e.g. a bathroom that can only reach a
    // bedroom). Small strips are cheap to permute, so try the other orders before giving the structure up.
    const small = groups.every(g => g.length <= 4) && groups.reduce((a, g) => a * [1, 1, 2, 6, 24][g.length], 1) <= 48;
    if (!small) return;
    const perms = (a: RoomItem[]): RoomItem[][] => a.length <= 1 ? [a] : a.flatMap((x, i) => perms([...a.slice(0, i), ...a.slice(i + 1)]).map(r => [x, ...r]));
    const okPin = (g: RoomItem[]) => g.every((it, i) => !it.pinEnd || (it.pinEnd === 'start' ? i === 0 : i === g.length - 1));
    let bestAlt: { order: RoomItem[][]; ev: Evald } | null = null;
    const rec = (gi: number, acc: RoomItem[][]) => {
      if (gi === groups.length) {
        const e2 = evaluate(ctx, prog, strips, acc);
        if (e2 && (!bestAlt || e2.score > bestAlt.ev.score)) bestAlt = { order: acc, ev: e2 };
        return;
      }
      for (const p of perms(groups[gi])) if (okPin(p)) rec(gi + 1, [...acc, p]);
    };
    rec(0, []);
    if (bestAlt) { const b = bestAlt as { order: RoomItem[][]; ev: Evald }; found.push({ order: b.order, strips, score: b.ev.score, ev: b.ev, v0 }); }
  };

  const dfs = (k: number) => {
    if (leaves >= LEAF_CAP || (ctx.stats.leaves ?? 0) > LEAF_BUDGET) return;
    if (k === idxs.length) {
      if (groups.some(g => g.length === 0)) return;
      let sl = passageT * PASS.lo, sh = passageT * PASS.hi;
      for (let j = 0; j < m; j++) { const [l, h] = stripBounds(j, true); if (l > h + 1e-9) return; sl += l; sh += h; }
      if (sl > H + 1e-9 || sh < H - 1e-9) return;
      leaves++; ctx.stats.leaves = (ctx.stats.leaves ?? 0) + 1; consider(); return;
    }
    const it = items[idxs[k]];
    const [dl, dh] = depthRange(it);
    const s = it.std;
    for (const j of allowed[idxs[k]]) {
      const sv = [dLo[j], dHi[j]];
      dLo[j] = Math.max(dLo[j], dl); dHi[j] = Math.min(dHi[j], dh);
      sMinA[j] += s.minArea; sMaxA[j] += Math.min(s.maxArea, 1e5); sInvAsp[j] += 1 / s.maxAspect; sAsp[j] += s.maxAspect;
      sMinDim[j] += s.minDim;
      groups[j].push(it);
      const [l, h] = stripBounds(j, false);
      let ok = l <= h + 1e-9 && sMinDim[j] <= W + 1e-9;
      if (ok) {
        let sl = passageT * PASS.lo;
        for (let q = 0; q < m; q++) sl += groups[q].length ? stripBounds(q, false)[0] : 0;
        ok = sl <= H + 1e-9;
      }
      if (ok) dfs(k + 1);
      groups[j].pop();
      sMinDim[j] -= s.minDim;
      sMinA[j] -= s.minArea; sMaxA[j] -= Math.min(s.maxArea, 1e5); sInvAsp[j] -= 1 / s.maxAspect; sAsp[j] -= s.maxAspect;
      dLo[j] = sv[0]; dHi[j] = sv[1];
    }
  };
  dfs(0);

  found.sort((a, b) => b.score - a.score);
  return found.slice(0, topK);
}

// ---------------------------------------------------------------------------
// Hill climbing on the order of rooms inside strips
// ---------------------------------------------------------------------------

function climb(ctx: EvalCtx, prog: FloorProgram, cand: Cand, maxEval = 140): Cand {
  let best = cand;
  let evals = 0;
  const tryOrder = (order: RoomItem[][]): boolean => {
    if (evals++ > maxEval) return false;
    const ev = evaluate(ctx, prog, best.strips, order);
    if (ev && ev.score > best.score + 1e-9) { best = { order, strips: best.strips, score: ev.score, ev, v0: best.v0 }; return true; }
    return false;
  };
  const pinned = (it: RoomItem) => !!it.pinEnd;
  let improved = true;
  while (improved && evals < maxEval) {
    improved = false;
    // whole-layout mirror
    const mirrored = best.order.map(g => {
      const arr = [...g].reverse();
      return arr.map(it => it.pinEnd ? it : it);
    });
    if (!best.order.flat().some(pinned) && tryOrder(mirrored)) { improved = true; continue; }
    for (let s = 0; s < best.order.length && evals < maxEval; s++) {
      const g = best.order[s];
      for (let a = 0; a < g.length && !improved; a++) {
        for (let b = a + 1; b < g.length && !improved; b++) {
          if (pinned(g[a]) || pinned(g[b])) continue;
          const ng = [...g]; [ng[a], ng[b]] = [ng[b], ng[a]];
          const no = best.order.map((x, i) => (i === s ? ng : x));
          if (tryOrder(no)) improved = true;
        }
      }
      if (improved) break;
      // reverse a strip (keeps pinned items at their ends)
      if (g.length > 1 && !g.some(pinned)) {
        const no = best.order.map((x, i) => (i === s ? [...x].reverse() : x));
        if (tryOrder(no)) { improved = true; break; }
      }
    }
  }
  return best;
}

// ---------------------------------------------------------------------------
// Footprints
// ---------------------------------------------------------------------------

function footprintCandidates(areaIdeal: number, areaMin: number, Wmax: number, Hmax: number, minFrontage: number, areaMax = Infinity): { W: number; H: number }[] {
  const out: { W: number; H: number }[] = [];
  const seen = new Set<string>();
  const add = (W: number, H: number) => {
    W = floorG(W); H = clamp(ceilG(H), GRID, floorG(Hmax));
    if (W < minFrontage || W > floorG(Wmax) + 1e-9 || H < 8) return;
    if (W * H < areaMin * 0.98) return;
    if (aspect(W, H) > 2.8) return;
    const k = `${W}x${H}`;
    if (!seen.has(k)) { seen.add(k); out.push({ W, H }); }
  };
  for (const wf of [1, 0.92, 0.84, 0.76, 0.68, 0.6]) {
    const W = floorG(Wmax * wf);
    for (const hf of [0.97, 1.05, 1.14]) add(W, areaIdeal * hf / W);
  }
  if (areaIdeal > Wmax * Hmax) add(Wmax, Hmax);
  // Rooms cannot be stretched past their maximum sizes, so a strip across width W has a maximum depth of
  // (sum of max areas)/W. Small programmes (few rooms) therefore need narrower / shallower footprints than the
  // ideal-area rule produces; offer candidates sized to the rooms' minimum and maximum capacity as well.
  const lo = areaMin * 1.05, hi = Math.max(lo, Math.min(areaMax * 0.97, areaIdeal * 1.15));
  for (const wf of [1, 0.85, 0.7, 0.58, 0.48, 0.4]) {
    const W = floorG(Math.max(Wmax * wf, minFrontage));
    for (const t of [0, 0.25, 0.5, 0.75, 1]) add(W, (lo + (hi - lo) * t) / W);
  }
  // Tight programmes (rooms can barely absorb the area they need, typical for small ground floors under a bigger
  // upper floor): the feasible window is narrow in BOTH W and H, so sample the frontage every foot.
  if (areaMax * 0.97 < areaIdeal * 1.35) {
    for (let W = floorG(Wmax); W >= minFrontage; W -= 1) {
      // every 0.5 ft depth inside the capacity window (the stair depth equals this depth and the bathroom depth is capped,
      // so exact depths matter, not just areas)
      for (let H = Math.max(8, ceilG(lo / W)); H * W <= hi + 1e-9 && H <= 24; H += GRID) add(W, H);
    }
  }
  return out;
}

// ---------------------------------------------------------------------------
// Public: solve a whole building
// ---------------------------------------------------------------------------

export interface BuildingSolution {
  floors: SolvedFloor[];
  W: number; H: number;
  score: number;
}

export interface SolveResult {
  solution: BuildingSolution | null;
  stats: SolveStats;
  /** Hard lower bounds used for the explanation when impossible. */
  minAreaNeeded: number;
  idealAreaNeeded: number;
  buildableArea: number;
  impossible?: string;
}

const MARGIN = 0.5; // ft between buildable edge and wall centre-line
/** Deterministic work limit (counted in layout evaluations, never wall-clock time). */
// Search effort. The fast pass keeps ordinary requests quick; generate.ts re-runs a request that found nothing with the
// deep pass (4x the evaluation budget, 4x the per-structure leaf cap) before it reports failure.
let EVAL_BUDGET = 60000;
let LEAF_BUDGET = 120000;
let LEAF_CAP_DEFAULT = 2000;
export function setSearchEffort(deep: boolean) {
  EVAL_BUDGET = deep ? 240000 : 60000;
  LEAF_BUDGET = deep ? 480000 : 120000;
  LEAF_CAP_DEFAULT = deep ? 8000 : 2000;
}

export function solveBuilding(P: SolveParams): SolveResult {
  // Memo caches are keyed by room ids/widths only; sizes depend on the strategy and programme,
  // so they must never leak between solves (e.g. when the user regenerates with other inputs).
  feasCache.clear(); stackCache.clear();
  const ct = P.strat.courtyard;
  // Without a living/dining/family room the passage doubles as the entrance lobby, so it needs room for a door (3 ft + clearance).
  const hasPublicHub = P.programs[0].items.some(i => i.type === 'living' || i.type === 'family' || i.type === 'dining');
  PASS = ct ? { lo: ct.lo, hi: ct.hi, id: ct.ideal } : hasPublicHub ? { lo: 3.5, hi: 5, id: 4 } : { lo: 4, hi: 5.5, id: 4.5 };
  const stats: SolveStats = { reasons: new Map(), evaluated: 0, debug: (P as { debug?: boolean }).debug ? [] : undefined };
  const frame = P.frame;
  const margin = P.margin ?? MARGIN;
  const Wmax = floorG(frame.frontage - 2 * margin);
  const Hmax = floorG(frame.depth - 2 * margin);
  const buildableArea = frame.frontage * frame.depth;

  const ground = P.programs[0];
  const floorMin = (p: FloorProgram) => p.items.reduce((a, it) => a + it.std.minArea, 0);
  const floorIdeal = (p: FloorProgram) => p.items.reduce((a, it) => a + it.std.idealArea, 0);
  const maxMin = Math.max(...P.programs.map(floorMin));
  const base: SolveResult = {
    solution: null, stats, minAreaNeeded: floorMin(ground), idealAreaNeeded: floorIdeal(ground), buildableArea,
  };
  if (Wmax < 8 || Hmax < 8) return { ...base, impossible: 'The buildable area is too small to build anything.' };
  if (floorMin(ground) > Wmax * Hmax) {
    return { ...base, impossible: `The ground floor needs at least ${Math.round(floorMin(ground))} sq ft of room area at minimum sizes, but the buildable area is only ${Math.round(Wmax * Hmax)} sq ft after wall thickness.` };
  }
  void maxMin;

  const multi = P.programs.length > 1;
  const upperIdeal = multi ? Math.max(...P.programs.slice(1).map(floorIdeal)) : 0;
  const upperMin = multi ? Math.max(...P.programs.slice(1).map(floorMin)) : 0;
  const floorMaxA = (p: FloorProgram) => p.items.reduce((a, it) => a + Math.min(it.std.maxArea, 1e5), 0);
  // Footprint target: the rooms' ideal area (+ circulation), raised towards the strategy's utilisation target of the
  // buildable area but never beyond 92 % of what the rooms can absorb at their maximum sizes (no oversized rooms).
  const needIdeal = Math.max(floorIdeal(ground), multi ? upperIdeal * 0.95 : 0) * (1 + P.strat.circulationAllowance);
  const reach = Math.min(Wmax * Hmax * P.strat.utilisationTarget / (multi ? 1.15 : 1), floorMaxA(ground) * 0.92);
  // multi-storey: upper floors must nest inside the ground footprint around the shared stair, so only grow modestly
  const A = multi ? needIdeal : Math.max(needIdeal, reach);
  const areaMin = Math.max(floorMin(ground), upperMin) * 1.02;
  const minFront = Math.max(9.5, ...ground.items.map(i => i.std.minDim));
  const fps = footprintCandidates(A, areaMin, Wmax, Hmax, minFront, floorMaxA(ground));
  if (!fps.length) return { ...base, impossible: 'No footprint inside the buildable area can hold the requested rooms at their minimum sizes.' };

  let bestSol: BuildingSolution | null = null;

  for (const fp of fps) {
    if ((stats.evaluated > EVAL_BUDGET || (stats.leaves ?? 0) > LEAF_BUDGET) && bestSol) break;
    const { W, H } = fp;
    const du = margin + roundG((Wmax - W) / 2);
    const dv = margin;
    const centreSolver = { u: du + W / 2, v: dv + H / 2 };
    const centre = frame.solverPointToPlot(centreSolver.u, centreSolver.v);
    const ctxFor = (originV: number, w = W): EvalCtx => ({
      P, W: w, stats, origin: { u: du, v: originV }, footprintCentre: centre,
    });

    const groundCtx = ctxFor(dv);
    const stairPins: (undefined | 'start' | 'end')[] = ground.items.some(i => i.type === 'staircase') ? ['start', 'end'] : [undefined];

    const groundCands: Cand[] = [];
    for (const pin of stairPins) {
      const gp: FloorProgram = {
        ...ground,
        items: ground.items.map(it => (it.type === 'staircase' ? { ...it, pinEnd: pin } : it)),
      };
      const mLo = Math.max(1, Math.ceil(H / 21)), mHi = Math.max(mLo, Math.min(4, Math.floor(H / 8)));
      for (let m = mLo; m <= mHi; m++) {
        if (m > gp.items.length) break;
        const passOptions = ct ? [] as number[] : [-1];
        if (m >= 2) for (let p = 0; p < m - 1; p++) passOptions.push(p);
        for (const pa of passOptions) {
          const cs: Cand[] = [];
          for (const vi of itemVariants(gp.items)) {
            if (m > vi.length) continue;
            cs.push(...searchStructure(groundCtx, { ...gp, items: vi }, H, m, pa, 4));
          }
          cs.sort((a, b) => b.score - a.score); cs.length = Math.min(cs.length, 8);
          for (const c of cs) {
            const cl = climb(groundCtx, { ...gp, items: c.order.flat() }, c);
            if (cl.ev.violations > 0) continue;
            groundCands.push(cl);
            stats.debug?.push({ W, H, score: cl.score, rooms: cl.ev.rooms, strips: cl.strips });
          }
        }
      }
    }
    if (!groundCands.length) bump(stats, 'ground floor: no arrangement satisfies the constraints');
    groundCands.sort((a, b) => b.score - a.score);
    const seenSig = new Set<string>();
    const distinct: Cand[] = [];
    for (const c of groundCands) {
      const sig = c.strips.map(s => s.t).join(',') + '|' + c.order.map(g => g.map(i => i.id).join('>')).join('/');
      if (seenSig.has(sig)) continue;
      seenSig.add(sig); distinct.push(c);
    }
    // single storey: the best one. Multi-storey: keep a diverse set (upper floors often need a passage).
    const top: Cand[] = distinct.slice(0, multi ? 4 : 1);

    for (const gc of top) {
      const floors: SolvedFloor[] = [];
      const gRooms = gc.ev.rooms.map(r => ({ ...r }));
      const stairRoom = gRooms.find(r => r.type === 'staircase');
      const gFloor: SolvedFloor = {
        floorIndex: 0, footprint: { x: du, y: dv, w: W, h: H },
        rooms: gRooms.map(r => ({ ...r, x: r.x + du, y: r.y + dv })),
        strips: gc.strips.map(s => ({ ...s, v: s.v + dv })), access: gc.ev.access, score: gc.score,
      };
      floors.push(gFloor);
      let total = gc.score;
      let ok = true;

      if (multi) {
        if (!stairRoom) { ok = false; }
        else {
          const stairEnd: 'start' | 'end' = stairRoom.x < 1e-6 ? 'start' : 'end';
          gFloor.stairEnd = stairEnd;
          const stairAbs: GRoom = { ...stairRoom, x: stairRoom.x + du, y: stairRoom.y + dv };
          for (let f = 1; f < P.programs.length; f++) {
            const up = solveUpper(P, P.programs[f], stairEnd, stairAbs, H, W, du, dv, stats, centre);
            if (!up) { ok = false; break; }
            floors.push(up); total += up.score;
          }
        }
      }
      if (!ok) { bump(stats, 'upper floor could not be arranged around the shared staircase'); continue; }
      bump(stats, 'ok building');
      // modest preference for using more of the buildable area (compact is not tiny)
      const util = (W * H) / Math.max(1, Wmax * Hmax);
      const sc = total / P.programs.length + P.strat.utilWeight * util - 10 * Math.abs(Math.log((W / H) / P.strat.shapePref));
      if (!bestSol || sc > bestSol.score) bestSol = { floors, W, H, score: sc };
    }
  }

  // ---- transposed pass (single storey): strips run front-to-back, so a side passage can serve
  // two rows of rooms. The result competes on the same score as the across-frontage plans.
  if (!multi) {
    const fpsT = footprintCandidates(A, areaMin, Hmax, Wmax, 0).filter(f => f.H >= minFront);
    for (const fp of fpsT) {
      if ((stats.evaluated > EVAL_BUDGET || (stats.leaves ?? 0) > LEAF_BUDGET) && bestSol) break;
      const Wt = fp.W, Ht = fp.H;                 // Wt = depth (strip length), Ht = frontage (stacking)
      const du = margin + roundG((Wmax - Ht) / 2), dv = margin;
      const centre = frame.solverPointToPlot(du + Ht / 2, dv + Wt / 2);
      const ctx: EvalCtx = { P, W: Wt, stats, origin: { u: du, v: dv }, footprintCentre: centre, frontSide: 'west', transposed: true };
      const gp: FloorProgram = { ...ground };
      const cands: Cand[] = [];
      const mLo = Math.max(1, Math.ceil(Ht / 21)), mHi = Math.max(mLo, Math.min(4, Math.floor(Ht / 8)));
      for (let m = mLo; m <= mHi; m++) {
        const passOptions = ct ? [] as number[] : [-1];
        for (let p = 0; p < m - 1; p++) passOptions.push(p);
        for (const pa of passOptions) {
          const cs: Cand[] = [];
          for (const vi of itemVariants(gp.items)) {
            if (m > vi.length) continue;
            cs.push(...searchStructure(ctx, { ...gp, items: vi }, Ht, m, pa, 4));
          }
          cs.sort((a, b) => b.score - a.score);
          for (const c of cs.slice(0, 6)) {
            const cl = climb(ctx, { ...gp, items: c.order.flat() }, c);
            if (cl.ev.violations > 0) continue;
            cands.push(cl);
          }
        }
      }
      cands.sort((a, b) => b.score - a.score);
      const best = cands[0];
      if (!best) continue;
      const util = (Wt * Ht) / Math.max(1, Wmax * Hmax);
      const sc = best.score + P.strat.utilWeight * util - 10 * Math.abs(Math.log((Ht / Wt) / P.strat.shapePref));
      if (!bestSol || sc > bestSol.score) {
        const sf: SolvedFloor = {
          floorIndex: 0, footprint: { x: du, y: dv, w: Ht, h: Wt },
          rooms: best.ev.rooms.map(r => ({ ...r, x: du + r.y, y: dv + r.x, w: r.h, h: r.w })),
          strips: [], access: best.ev.access, score: best.score,
        };
        bestSol = { floors: [sf], W: Ht, H: Wt, score: sc };
      }
    }
  }

  if (!bestSol) return { ...base, impossible: undefined };
  return { ...base, solution: bestSol };
}

/**
 * Upper floor: an independent solve inside the ground footprint whose staircase
 * occupies EXACTLY the ground-floor stair rectangle (same width, depth, position).
 */
function solveUpper(
  P: SolveParams, prog: FloorProgram, stairEnd: 'start' | 'end', stair: GRoom, Hg: number, W: number,
  du: number, dv: number, stats: SolveStats, centre: { x: number; y: number },
): SolvedFloor | null {
  const items = prog.items.map(it => (it.type === 'staircase' ? { ...it, pinEnd: stairEnd, fixedLen: stair.w } : it));
  const savedPass = PASS; PASS = { lo: 3.5, hi: 5, id: 4 };
  try { return solveUpperInner(P, prog, items, stairEnd, stair, Hg, W, du, dv, stats, centre); } finally { PASS = savedPass; }
}

function solveUpperInner(
  P: SolveParams, prog: FloorProgram, items: RoomItem[], stairEnd: 'start' | 'end', stair: GRoom, Hg: number, W: number,
  du: number, dv: number, stats: SolveStats, centre: { x: number; y: number },
): SolvedFloor | null {
  const up: FloorProgram = { ...prog, items };
  const vs = stair.y - dv;                 // stair start, relative to the footprint front
  const ideal = items.reduce((a, it) => a + it.std.idealArea, 0);
  const minA = items.reduce((a, it) => a + it.std.minArea, 0);
  const A = ideal * (1 + P.strat.circulationAllowance);
  const minWu = ceilG(Math.max(stair.w + 4.5, 12));
  const maxUp = items.reduce((a2, it) => a2 + Math.min(it.std.maxArea, 1e5), 0);
  const lo = minA * 1.05, hi = Math.max(lo, Math.min(maxUp * 0.97, A * 1.3));
  // Candidate (width, depth) pairs for the upper floor. It must nest inside the ground footprint and its rooms cannot
  // stretch past their maximum sizes, so the feasible window can be narrow in both directions: sample it finely and
  // try the pairs closest to the ideal area first.
  const pairs: { Wu: number; Hu: number }[] = [];
  const seenP = new Set<string>();
  const addP = (Wu: number, Hu: number) => {
    Wu = floorG(Wu); Hu = clamp(ceilG(Hu), Math.min(ceilG(stair.h), Hg), Hg);
    if (Wu < minWu || Wu > W + 1e-9 || Wu * Hu < minA * 1.02 || Wu * Hu > maxUp * 0.99) return;
    const k = `${Wu}x${Hu}`; if (!seenP.has(k)) { seenP.add(k); pairs.push({ Wu, Hu }); }
  };
  for (let Wu = W; Wu >= minWu; Wu -= 1) for (const t of [0.1, 0.4, 0.7, 1]) addP(Wu, (lo + (hi - lo) * t) / Wu);
  addP(W, Hg);
  pairs.sort((p1, p2) => Math.abs(p1.Wu * p1.Hu - A) - Math.abs(p2.Wu * p2.Hu - A) || p2.Wu - p1.Wu);
  let best: SolvedFloor | null = null;
  let hits = 0;
  for (const { Wu, Hu } of pairs.slice(0, 60)) {
    if (hits >= 3) break;
    const originU = du + (stairEnd === 'end' ? W - Wu : 0);
    {
      let hitThis = false;
      const mHi = Math.min(4, Math.floor(Hu / 8), items.length);
      for (let m = 1; m <= mHi; m++) {
        for (let j = 0; j < m; j++) {
          const passOptions = [-1];
          for (let p = 0; p < m - 1; p++) passOptions.push(p);
          for (const pa of passOptions) {
            if (stats.evaluated > EVAL_BUDGET || (stats.leaves ?? 0) > LEAF_BUDGET) return best;
            const pin: Pin = { j, t: stair.h, vs, Hg };
            const ctx: EvalCtx = { P, W: Wu, stats, footprintCentre: centre, origin: { u: originU, v: dv } };
            const cands: Cand[] = [];
            for (const vi of itemVariants(items)) {
              if (m > vi.length) continue;
              cands.push(...searchStructure(ctx, { ...up, items: vi }, Hu, m, pa, 3, pin, 500));
            }
            cands.sort((x, y) => y.score - x.score); cands.length = Math.min(cands.length, 4);
            for (const c0 of cands) {
              const c = climb(ctx, { ...up, items: c0.order.flat() }, c0);
              if (c.ev.violations > 0) continue;
              const v0 = c.v0 ?? 0;
              hitThis = true;
              if (!best || c.score > best.score) {
                best = {
                  floorIndex: prog.floorIndex, footprint: { x: originU, y: dv + v0, w: Wu, h: Hu },
                  rooms: c.ev.rooms.map(r => ({ ...r, x: r.x + originU, y: r.y + dv + v0 })),
                  strips: c.strips.map(s => ({ ...s, v: s.v + dv + v0 })), access: c.ev.access, score: c.score,
                };
              }
            }
          }
        }
      }
      if (hitThis) hits++;
    }
  }
  return best;
}

export { buildPlotFrame, stdFor, HABITABLE };
