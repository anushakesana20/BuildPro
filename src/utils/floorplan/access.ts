/**
 * Circulation analysis. Works in ANY frame (it only uses shared walls), so the
 * solver (road-aligned frame) and the final plan (plot frame) use the same code.
 *
 * It decides which rooms are joined by doors, guaranteeing (or reporting the
 * failure of) the following hard rules:
 *   - a valid main entrance on an exterior wall of a hub room,
 *   - every room reachable from the entrance (or from the stair on upper floors)
 *     without crossing a bedroom (only attached bathrooms/balconies hang off one),
 *   - at least one common bathroom reachable from circulation when required,
 *   - corridors actually serve at least two rooms.
 */
import type { Rect, Side } from './frame';
import { sharedWall, exteriorEdges, type GRoom } from './geom';
import { HUBS, doorCost, doorWidthFor, type Strategy } from './catalog';

export interface AccessCtx {
  footprint: Rect;
  frontSide: Side;
  floorIndex: number;
  entry: 'outside' | 'stair';
  strat: Strategy;
}

export interface DoorEdge {
  child: string;
  parent: string | 'outside';
  kind: 'main' | 'internal' | 'parking' | 'balcony' | 'opening';
}

export interface AccessResult {
  ok: boolean;
  reasons: string[];
  edges: DoorEdge[];
  penalty: number;
  entranceId: string | null;
  entranceSide: Side | null;
  hops: Map<string, number>;
  attachedBaths: number;
  commonBaths: number;
}

const MAIN_DOOR = 3.5;
const CLEAR = 0.9; // jamb + wall clearance on top of the door leaf

function passable(parent: GRoom, child: GRoom, stairIsHub: boolean): boolean {
  if (HUBS.has(parent.type)) return true;
  if (parent.type === 'staircase') return stairIsHub;
  if (parent.type === 'kitchen') return child.type === 'utility' || child.type === 'store';
  if (parent.type === 'utility') return child.type === 'store';
  if (parent.type === 'bedroom') return child.type === 'bathroom' || child.type === 'balcony';
  if (parent.type === 'guest') return child.type === 'bathroom';
  return false;
}

export function analyzeAccess(rooms: GRoom[], ctx: AccessCtx): AccessResult {
  const reasons: string[] = [];
  const edges: DoorEdge[] = [];
  const hops = new Map<string, number>();
  const res: AccessResult = {
    ok: true, reasons, edges, penalty: 0, entranceId: null, entranceSide: null, hops, attachedBaths: 0, commonBaths: 0,
  };
  const fail = (m: string) => { res.ok = false; reasons.push(m); };
  const n = rooms.length;
  const idx = new Map(rooms.map((r, i) => [r.id, i] as const));

  // Neighbour matrix (door-capable shared walls)
  const nb: number[][] = rooms.map(() => []);
  const segLen: number[][] = rooms.map(() => new Array(n).fill(0));
  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const s = sharedWall(rooms[i], rooms[j]);
      if (!s) continue;
      segLen[i][j] = segLen[j][i] = s.len;
      if (s.len >= doorWidthFor(rooms[i].type, rooms[j].type) + CLEAR) { nb[i].push(j); nb[j].push(i); }
    }
  }

  // ---- entry point ------------------------------------------------------
  // Upper floors always arrive by the stair. On the ground floor the stair is only a hub (lobby) when the floor has no
  // living/dining/family/passage to organise the plan around, e.g. a ground floor holding just a bedroom.
  const stairIsHub = ctx.floorIndex > 0 || (rooms.some(r => r.type === 'staircase') && !rooms.some(r => r.type === 'living' || r.type === 'family' || r.type === 'dining'));
  const dist = new Array(n).fill(Infinity);
  const parent = new Array(n).fill(-1);
  const done = new Array(n).fill(false);
  let start = -1;
  if (ctx.entry === 'stair') {
    start = rooms.findIndex(r => r.type === 'staircase');
    if (start < 0) { fail('No staircase to arrive from.'); return res; }
    dist[start] = 0;
    res.entranceId = rooms[start].id;
  } else {
    const order = ['living', 'family', 'dining', ...(stairIsHub ? ['staircase'] : []), 'corridor', 'guest', 'bedroom', 'kitchen', 'study'];
    let best: { i: number; side: Side; cost: number } | null = null;
    for (let oi = 0; oi < order.length && !best; oi++) {
      rooms.forEach((r, i) => {
        if (r.type !== order[oi]) return;
        for (const e of exteriorEdges(r, ctx.footprint)) {
          if (e.len < (r.type === 'corridor' ? 3 : MAIN_DOOR) + CLEAR) continue;
          const c = (e.side === ctx.frontSide ? 0 : e.side === oppositeSide(ctx.frontSide) ? 9 : 5) + oi * 3;
          if (!best || c < best.cost) best = { i, side: e.side, cost: c };
        }
      });
    }
    const chosen = best as { i: number; side: Side; cost: number } | null;
    if (!chosen) { fail('No room can host a main entrance on an exterior wall.'); return res; }
    start = chosen.i;
    dist[start] = chosen.cost * 0.5;
    res.penalty += chosen.cost * 0.5;
    res.entranceId = rooms[start].id;
    res.entranceSide = chosen.side;
    edges.push({ child: rooms[start].id, parent: 'outside', kind: 'main' });
  }
  hops.set(rooms[start].id, 0);

  // ---- Dijkstra over non-bathroom, non-parking rooms --------------------
  const skip = (r: GRoom) => r.type === 'bathroom' || r.type === 'parking';
  for (let it = 0; it < n; it++) {
    let u = -1;
    for (let i = 0; i < n; i++) if (!done[i] && dist[i] < Infinity && (u < 0 || dist[i] < dist[u])) u = i;
    if (u < 0) break;
    done[u] = true;
    for (const v of nb[u]) {
      if (done[v] || skip(rooms[v]) || v === start) continue;
      if (!passable(rooms[u], rooms[v], stairIsHub)) continue;
      const c = doorCost(rooms[u].type, rooms[v].type, ctx.strat, !stairIsHub);
      if (c === null) continue;
      const nd = dist[u] + 0.4 + c;
      if (nd < dist[v] - 1e-9) { dist[v] = nd; parent[v] = u; }
    }
  }
  for (let i = 0; i < n; i++) {
    if (skip(rooms[i]) || i === start) continue;
    if (parent[i] < 0) { fail(`"${rooms[i].name ?? rooms[i].type}" cannot be reached through a permitted door.`); continue; }
    const p = parent[i];
    const kind = rooms[i].type === 'balcony' ? 'balcony' : 'internal';
    edges.push({ child: rooms[i].id, parent: rooms[p].id, kind });
    res.penalty += dist[i] - dist[p];
    let h = 1, q = p;
    while (q !== start && q >= 0) { h++; q = parent[q]; }
    hops.set(rooms[i].id, h);
    if (rooms[i].type === 'bedroom' && h > 3) res.penalty += 0.4 * (h - 3);
  }

  // ---- bathrooms ----------------------------------------------------------
  const baths = rooms.map((r, i) => ({ r, i })).filter(x => x.r.type === 'bathroom');
  if (baths.length) {
    const sleeping = rooms.filter(r => r.type === 'bedroom' || r.type === 'guest');
    const hasPublic = rooms.some(r => ['living', 'dining', 'family', 'kitchen'].includes(r.type));
    // A ground floor that is only a stair lobby around ONE bedroom (no living/dining/kitchen/study) behaves like an upper
    // floor: that bedroom may have its own (attached) bathroom, otherwise the only possible plan is rejected.
    const lobbyOnly = ctx.floorIndex === 0 && stairIsHub && sleeping.length <= 1 && !hasPublic;
    const needCommon = (ctx.floorIndex === 0 && !lobbyOnly) || hasPublic || sleeping.length >= 2 || rooms.some(r => r.type === 'study');
    const reachable = (i: number) => i === start || parent[i] >= 0 || skip(rooms[i]);
    const hubOpts = (bi: number) => nb[bi]
      .filter(j => reachable(j) && !skip(rooms[j]) && (HUBS.has(rooms[j].type) || (rooms[j].type === 'staircase' && stairIsHub)))
      .map(j => ({ j, c: doorCost(rooms[j].type, 'bathroom', ctx.strat, !stairIsHub) }))
      .filter(o => o.c !== null)
      .sort((a, b) => (a.c as number) - (b.c as number));
    const bedOpts = (bi: number) => nb[bi].filter(j => (rooms[j].type === 'bedroom' || rooms[j].type === 'guest') && reachable(j));

    const hubCount = baths.map(b => hubOpts(b.i).length);
    const used = new Set<number>();
    const sleepTaken = new Set<number>();
    let commonPick = -1;
    if (needCommon) {
      baths.forEach((b, k) => {
        if (hubCount[k] === 0) return;
        // prefer a bath that has few bedroom options (keeps the others for attachment) and a cheap hub door
        const score = bedOpts(b.i).length * 2 - (hubOpts(b.i)[0].c as number);
        if (commonPick < 0 || score < (bedOpts(baths[commonPick].i).length * 2 - (hubOpts(baths[commonPick].i)[0].c as number))) commonPick = k;
      });
      if (commonPick < 0) fail('No bathroom is reachable from circulation without crossing a bedroom.');
    }
    const place = (k: number, parentIdx: number, attached: boolean) => {
      const b = baths[k];
      edges.push({ child: b.r.id, parent: rooms[parentIdx].id, kind: 'internal' });
      res.penalty += doorCost(rooms[parentIdx].type, 'bathroom', ctx.strat, !stairIsHub) ?? 0;
      hops.set(b.r.id, (hops.get(rooms[parentIdx].id) ?? 0) + 1);
      used.add(k);
      if (attached) res.attachedBaths++; else res.commonBaths++;
    };
    if (commonPick >= 0) place(commonPick, hubOpts(baths[commonPick].i)[0].j, false);

    // remaining baths: attach to sleeping rooms (fewest options first), else hub
    const rest = baths.map((_, k) => k).filter(k => !used.has(k))
      .sort((a, b) => bedOpts(baths[a].i).length - bedOpts(baths[b].i).length);
    for (const k of rest) {
      const opts = bedOpts(baths[k].i).filter(j => !sleepTaken.has(j))
        .sort((a, b) => (rooms[a].type === 'bedroom' ? 0 : 1) - (rooms[b].type === 'bedroom' ? 0 : 1) || a - b);
      if (opts.length) { sleepTaken.add(opts[0]); place(k, opts[0], true); continue; }
      const h = hubOpts(baths[k].i);
      if (h.length) { place(k, h[0].j, false); continue; }
      const anyBed = bedOpts(baths[k].i);
      if (anyBed.length && !needCommon) { place(k, anyBed[0], true); continue; }
      fail(`"${baths[k].r.name ?? 'Bathroom'}" has no permitted door.`);
    }
  }

  // ---- parking: open to outside; optional interior door -------------------
  for (let i = 0; i < n; i++) {
    if (rooms[i].type !== 'parking') continue;
    const cand = nb[i].filter(j => (rooms[j].type === 'living' || rooms[j].type === 'corridor') && (j === start || parent[j] >= 0));
    if (cand.length) edges.push({ child: rooms[i].id, parent: rooms[cand[0]].id, kind: 'parking' });
  }

  // ---- optional wide openings -------------------------------------------
  const hasEdge = (a: string, b: string) => edges.some(e => (e.child === a && e.parent === b) || (e.child === b && e.parent === a));
  const byType = (t: string) => rooms.filter(r => r.type === t);
  for (const l of byType('living')) for (const d of byType('dining')) {
    const i = idx.get(l.id)!, j = idx.get(d.id)!;
    if (segLen[i][j] >= 4.9 && !hasEdge(l.id, d.id)) edges.push({ child: d.id, parent: l.id, kind: 'opening' });
  }
  for (const d of byType('dining')) for (const k of byType('kitchen')) {
    const i = idx.get(d.id)!, j = idx.get(k.id)!;
    if (segLen[i][j] >= 3.9 && !hasEdge(d.id, k.id)) edges.push({ child: k.id, parent: d.id, kind: 'internal' });
  }

  // ---- open-plan strategies: a wide opening (not a door) between living and dining
  if (ctx.strat.openPlan > 0) {
    for (const e of edges) {
      const a = idx.get(e.child), b = e.parent === 'outside' ? undefined : idx.get(e.parent);
      if (a === undefined || b === undefined) continue;
      const types = [rooms[a].type, rooms[b].type];
      if (types.includes('living') && types.includes('dining') && segLen[a][b] >= 4.9) e.kind = 'opening';
    }
  }

  // ---- corridor must serve >= 2 rooms ------------------------------------
  for (const c of byType('corridor')) {
    const served = edges.filter(e => e.parent === c.id || e.child === c.id).length;
    if (served < 2) fail('A corridor serves fewer than two rooms.');
  }

  return res;
}

export function oppositeSide(s: Side): Side {
  return s === 'north' ? 'south' : s === 'south' ? 'north' : s === 'east' ? 'west' : 'east';
}
