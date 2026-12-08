import { describe, it, expect } from 'vitest';
import { generateBuildingPlans } from '../generate';
import { validateBuilding, validateFloorPlan, permittedRect } from '../validate';
import { buildPlotFrame, plotToBuildableLocal, buildableLocalToPlot } from '../frame';
import { overlapArea, rectInside } from '../geom';
import { analyzeAccess } from '../access';
import { classifyBuilding, strategyFor } from '../catalog';
import { toG } from '../openings';
import { editRoom, addRoom } from '../edit';
import { calculatePlanQuantities, builtUpAreaFromPlans } from '../quantities';
import { wallPieces } from '../wallPieces';
import { plot, req } from './helpers';
import type { FloorPlanData } from '@/types';

interface Cfg { name: string; L: number; W: number; floors: number; type: string; bed: number; bath: number; sel: string[]; road?: string; vastu?: boolean }

const CONFIGS: Cfg[] = [
  { name: '40x60 compact (regression)', L: 40, W: 60, floors: 1, type: 'Compact House', bed: 2, bath: 1, sel: ['living', 'dining', 'kitchen', 'parking', 'store', 'guest'] },
  { name: '40x60 compact, road East', L: 40, W: 60, floors: 1, type: 'Compact House', bed: 2, bath: 1, sel: ['living', 'dining', 'kitchen', 'parking', 'store', 'guest'], road: 'East' },
  { name: '40x60 compact, road North', L: 40, W: 60, floors: 1, type: 'Compact House', bed: 2, bath: 1, sel: ['living', 'dining', 'kitchen', 'parking', 'store', 'guest'], road: 'North' },
  { name: '40x60 compact, road West', L: 40, W: 60, floors: 1, type: 'Compact House', bed: 2, bath: 1, sel: ['living', 'dining', 'kitchen', 'parking', 'store', 'guest'], road: 'West' },
  { name: '30x40 2BHK', L: 30, W: 40, floors: 1, type: '2 BHK', bed: 2, bath: 2, sel: ['living', 'dining', 'kitchen'] },
  { name: '25x35 1BHK', L: 25, W: 35, floors: 1, type: '1 BHK', bed: 1, bath: 1, sel: ['living', 'kitchen'] },
  { name: '60x30 wide plot', L: 60, W: 30, floors: 1, type: '2 BHK', bed: 2, bath: 2, sel: ['living', 'dining', 'kitchen', 'parking'] },
  { name: '40x50 traditional + vastu', L: 40, W: 50, floors: 1, type: 'Traditional Indian House', bed: 3, bath: 2, sel: ['living', 'dining', 'kitchen', 'pooja', 'store'], vastu: true },
  { name: '30x50 3BHK two floors', L: 30, W: 50, floors: 2, type: '3 BHK', bed: 3, bath: 3, sel: ['living', 'dining', 'kitchen', 'parking'] },
  { name: '40x60 3BHK two floors, many rooms', L: 40, W: 60, floors: 2, type: '3 BHK', bed: 3, bath: 3, sel: ['living', 'dining', 'kitchen', 'parking', 'study', 'balcony', 'pooja', 'utility', 'store'] },
  { name: '50x80 villa two floors', L: 50, W: 80, floors: 2, type: 'Modern Villa', bed: 4, bath: 4, sel: ['living', 'dining', 'kitchen', 'parking', 'study', 'balcony', 'pooja', 'utility', 'store', 'guest', 'family'] },
];

const results = new Map<string, ReturnType<typeof generateBuildingPlans>>();
function gen(c: Cfg) {
  if (!results.has(c.name)) {
    results.set(c.name, generateBuildingPlans({
      plot: plot(c.L, c.W, c.floors, c.road ?? 'South'), requirements: req(c.sel, c.bed, c.bath, c.vastu), houseType: c.type, totalFloors: c.floors,
    }));
  }
  return results.get(c.name)!;
}

describe.each(CONFIGS)('generated plan: $name', (c) => {
  const r = () => gen(c);
  const plans = () => r().plans!;
  const requirements = req(c.sel, c.bed, c.bath, c.vastu);

  it('is generated successfully and passes the independent validator', () => {
    expect(r().plans, JSON.stringify(r().warnings)).not.toBeNull();
    const v = validateBuilding(plans(), requirements, c.type);
    expect(v.errors).toEqual([]);
  }, 60000);

  it('keeps every room inside the permitted buildable area (with wall thickness)', () => {
    for (const p of plans()) {
      const permit = permittedRect(p);
      for (const room of p.rooms) {
        expect(rectInside({ x: room.x, y: room.y, w: room.width, h: room.height }, permit, 1e-6), room.name).toBe(true);
      }
      // also in absolute plot terms
      const frame = buildPlotFrame(plot(c.L, c.W, c.floors, c.road ?? 'South'));
      expect(p.buildableX).toBeCloseTo(frame.buildable.x);
      expect(p.buildableWidth).toBeCloseTo(frame.buildable.width);
    }
  }, 60000);

  it('has no overlapping rooms and no unassigned space inside the footprint', () => {
    for (const p of plans()) {
      for (let i = 0; i < p.rooms.length; i++) for (let j = i + 1; j < p.rooms.length; j++) {
        const a = p.rooms[i], b = p.rooms[j];
        expect(overlapArea({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: b.x, y: b.y, w: b.width, h: b.height }), `${a.name}/${b.name}`).toBeLessThan(0.01);
      }
      const area = p.rooms.reduce((s, r) => s + r.width * r.height, 0);
      expect(area).toBeCloseTo(p.footprint!.width * p.footprint!.height, 3);
    }
  }, 60000);

  it('has plausible dimensions for every room', () => {
    for (const p of plans()) for (const room of p.rooms) {
      expect(room.width).toBeGreaterThan(0);
      expect(room.height).toBeGreaterThan(0);
      if (room.type === 'corridor') { expect(Math.min(room.width, room.height)).toBeGreaterThanOrEqual(3.5); continue; }
      const area = room.width * room.height;
      if (room.type === 'bedroom') { expect(area).toBeGreaterThanOrEqual(100); expect(Math.min(room.width, room.height)).toBeGreaterThanOrEqual(9.5); }
      if (room.type === 'kitchen') expect(area).toBeGreaterThanOrEqual(72);
      if (room.type === 'living') expect(area).toBeGreaterThanOrEqual(130);
      if (room.type === 'bathroom') { expect(area).toBeGreaterThanOrEqual(28); expect(area).toBeLessThanOrEqual(60); }
      if (room.type === 'parking') expect(Math.max(room.width, room.height)).toBeGreaterThanOrEqual(15.5);
      expect(Math.max(room.width, room.height) / Math.min(room.width, room.height)).toBeLessThan(6.1);
    }
  }, 60000);

  it('contains exactly the selected rooms and the exact bedroom/bathroom counts', () => {
    const all = plans().flatMap(p => p.rooms);
    expect(all.filter(r => r.type === 'bedroom').length).toBe(c.bed);
    expect(all.filter(r => r.type === 'bathroom').length).toBe(c.bath);
    for (const t of ['living', 'dining', 'kitchen', 'utility', 'pooja', 'study', 'store', 'balcony', 'parking', 'family', 'guest']) {
      expect(all.filter(r => r.type === t).length, t).toBe(c.sel.includes(t) ? 1 : 0);
    }
    const allowed = new Set([...c.sel, 'bedroom', 'bathroom', 'staircase', 'corridor']);
    for (const r of all) expect(allowed.has(r.type), `${r.name} was not requested`).toBe(true);
    expect(all.filter(r => r.type === 'staircase').length).toBe(c.floors > 1 ? c.floors : 0);
  }, 60000);

  it('is connected: every room is reachable from the entrance through doors that really exist', () => {
    for (const p of plans()) {
      const f = p.floor ?? 0;
      const access = analyzeAccess(p.rooms.map(toG), {
        footprint: { x: p.footprint!.x, y: p.footprint!.y, w: p.footprint!.width, h: p.footprint!.height },
        frontSide: p.frontWall!, floorIndex: f, entry: f === 0 ? 'outside' : 'stair', strat: strategyFor(classifyBuilding(c.type)),
      });
      expect(access.reasons).toEqual([]);
      // BFS over the doors stored in the plan itself
      const adj = new Map<string, Set<string>>();
      const link = (a: string, b: string) => { (adj.get(a) ?? adj.set(a, new Set()).get(a)!).add(b); (adj.get(b) ?? adj.set(b, new Set()).get(b)!).add(a); };
      let start: string | null = null;
      for (const d of p.doors) { if (d.connectsTo === 'outside' && d.kind === 'main') start = d.roomId; else if (d.connectsTo) link(d.roomId, d.connectsTo); }
      if (f > 0) start = p.rooms.find(r => r.type === 'staircase')!.id;
      expect(start).not.toBeNull();
      const seen = new Set<string>([start!]); const q = [start!];
      while (q.length) { const x = q.shift()!; for (const y of adj.get(x) ?? []) if (!seen.has(y)) { seen.add(y); q.push(y); } }
      for (const room of p.rooms) {
        if (room.type === 'parking') continue; // open car porch, reached from outside
        expect(seen.has(room.id), `${room.name} unreachable on floor ${f + 1}`).toBe(true);
      }
    }
  }, 60000);

  it('never makes a bedroom a walk-through and keeps one bathroom reachable without crossing a bedroom', () => {
    for (const p of plans()) {
      const byId = new Map(p.rooms.map(r => [r.id, r]));
      for (const d of p.doors) {
        const a = byId.get(d.roomId)!, b = d.connectsTo ? byId.get(d.connectsTo) : undefined;
        if (a && b) expect(a.type === 'bedroom' && b.type === 'bedroom', 'bedroom-bedroom door').toBe(false);
      }
      const baths = p.rooms.filter(r => r.type === 'bathroom');
      if (!baths.length || (p.rooms.filter(r => r.type === 'bedroom').length < 2 && p.floor !== 0)) continue;
      const common = baths.some(b => p.doors.some(d => (d.roomId === b.id || d.connectsTo === b.id) &&
        ['corridor', 'living', 'dining', 'family', 'staircase'].includes(byId.get(d.roomId === b.id ? d.connectsTo! : d.roomId)?.type ?? '')));
      expect(common, 'no common bathroom').toBe(true);
    }
  }, 60000);

  it('puts doors on real shared/exterior walls and windows only on exterior walls', () => {
    for (const p of plans()) {
      const v = validateFloorPlan(p, requirements, p.floor ?? 0, plans().length, c.type);
      expect(v.errors.filter(e => /door|window|wall/i.test(e))).toEqual([]);
      expect(p.doors.filter(d => d.kind === 'main').length).toBe((p.floor ?? 0) === 0 ? 1 : 0);
      for (const w of wallPieces(p)) for (const g of w.gaps) { expect(g.b).toBeGreaterThan(g.a); }
    }
  }, 60000);

  it('keeps furniture inside rooms, off door swings and not overlapping', () => {
    for (const p of plans()) {
      const v = validateFloorPlan(p, requirements, p.floor ?? 0, plans().length, c.type);
      expect(v.errors.filter(e => /furniture|blocks|outside|overlaps/i.test(e) && !/permitted/.test(e))).toEqual([]);
    }
  }, 60000);

  it('uses the same staircase rectangle and nested footprints on every floor', () => {
    if (c.floors < 2) return;
    const ps = plans();
    const g = ps[0].footprint!;
    for (const p of ps.slice(1)) {
      expect(rectInside({ x: p.footprint!.x, y: p.footprint!.y, w: p.footprint!.width, h: p.footprint!.height }, { x: g.x, y: g.y, w: g.width, h: g.height }, 1e-6)).toBe(true);
      expect(p.stairRect).toEqual(ps[0].stairRect);
    }
  }, 60000);

  it('is deterministic', () => {
    const again = generateBuildingPlans({ plot: plot(c.L, c.W, c.floors, c.road ?? 'South'), requirements, houseType: c.type, totalFloors: c.floors });
    expect(JSON.stringify(again.plans)).toBe(JSON.stringify(plans()));
  }, 120000);
});

describe('regression: 40x60 compact house (1 floor)', () => {
  const c = CONFIGS[0];
  it('has a plausible footprint, area, adjacency and circulation', () => {
    const p = gen(c).plans![0];
    const frame = buildPlotFrame(plot(40, 60));
    // buildable: 34 x 52 with front 5 (south, the road), rear 3, sides 3
    expect(frame.buildable).toEqual({ x: 3, y: 3, width: 34, height: 52 });
    const fp = p.footprint!;
    expect(fp.width * fp.height).toBeLessThanOrEqual(34 * 52);
    // the building is tight: no wasted space inside the footprint and modest circulation
    expect(p.metrics!.efficiency).toBeGreaterThan(0.82);
    // programme at ideal sizes is ~1,050 sq ft; footprint must be realistic, not stretched to fill the plot
    expect(p.metrics!.grossArea).toBeGreaterThan(900);
    expect(p.metrics!.grossArea).toBeLessThan(1500);
    const by = (t: string) => p.rooms.find(r => r.type === t)!;
    // kitchen opens from dining (or is directly adjacent to it)
    const k = by('kitchen'), d = by('dining'), l = by('living');
    const touch = (a: typeof k, b: typeof k) => overlapArea({ x: a.x - 0.1, y: a.y - 0.1, w: a.width + 0.2, h: a.height + 0.2 }, { x: b.x, y: b.y, w: b.width, h: b.height }) > 0;
    expect(touch(k, d)).toBe(true);
    expect(touch(l, d)).toBe(true);
    // living is on the road side with the entrance; parking is on the road frontage
    const frontY = fp.y + fp.height; // road is south
    expect(Math.abs(by('parking').y + by('parking').height - frontY)).toBeLessThan(1e-6);
    const main = p.doors.find(x => x.kind === 'main')!;
    expect(p.rooms.find(r => r.id === main.roomId)!.type).toBe('living');
    expect(main.wall).toBe('south');
    // bedrooms are behind the public zone (further from the road than the living room)
    for (const b of p.rooms.filter(r => r.type === 'bedroom')) expect(b.y + b.height / 2).toBeLessThan(l.y + l.height / 2);
    // the building touches the front setback line from the inside
    expect(fp.y + fp.height).toBeLessThanOrEqual(frame.buildable.y + frame.buildable.height);
  });
});

describe('coordinate frames', () => {
  const roads = ['South', 'North', 'East', 'West'];
  it.each(roads)('solver <-> plot conversion round-trips and stays inside the buildable area (road %s)', (road) => {
    const f = buildPlotFrame(plot(40, 60, 1, road, { f: 6, r: 4, l: 2, rt: 5 }));
    const sRect = { x: 2, y: 3, w: 10, h: 12 };
    const pRect = f.solverToPlot(sRect);
    const back = f.plotToSolver(pRect);
    expect(back.x).toBeCloseTo(sRect.x); expect(back.y).toBeCloseTo(sRect.y);
    expect(back.w).toBeCloseTo(sRect.w); expect(back.h).toBeCloseTo(sRect.h);
    const b = f.buildable;
    expect(rectInside({ x: pRect.x, y: pRect.y, w: pRect.w, h: pRect.h }, { x: b.x, y: b.y, w: b.width, h: b.height })).toBe(true);
    // front-edge of the solver frame (v = 0) lies on the road side of the buildable rectangle
    const front = f.solverToPlot({ x: 0, y: 0, w: f.frontage, h: 0 });
    if (road === 'South') expect(front.y).toBeCloseTo(b.y + b.height);
    if (road === 'North') expect(front.y).toBeCloseTo(b.y);
    if (road === 'East') expect(front.x).toBeCloseTo(b.x + b.width);
    if (road === 'West') expect(front.x).toBeCloseTo(b.x);
  });
  it('applies the front setback on the road side and respects zero setbacks', () => {
    expect(buildPlotFrame(plot(40, 60, 1, 'South', { f: 7, r: 2, l: 3, rt: 3 })).buildable).toEqual({ x: 3, y: 2, width: 34, height: 51 });
    expect(buildPlotFrame(plot(40, 60, 1, 'North', { f: 7, r: 2, l: 3, rt: 3 })).buildable).toEqual({ x: 3, y: 7, width: 34, height: 51 });
    expect(buildPlotFrame(plot(40, 60, 1, 'South', { f: 0, r: 0, l: 0, rt: 0 })).buildable).toEqual({ x: 0, y: 0, width: 40, height: 60 });
  });
  it('plot <-> buildable-local conversions are inverse', () => {
    const f = buildPlotFrame(plot(40, 60));
    const p = { x: 12.5, y: 20 };
    const l = plotToBuildableLocal(f, p);
    expect(l).toEqual({ x: 9.5, y: 17 });
    expect(buildableLocalToPlot(f, l)).toEqual(p);
  });
});

describe('impossible combinations are reported, never forced', () => {
  it('rejects a house that cannot fit with a clear explanation', () => {
    const r = generateBuildingPlans({ plot: plot(20, 25), requirements: req(['living', 'dining', 'kitchen', 'parking', 'guest'], 4, 4), houseType: '4 BHK', totalFloors: 1 });
    expect(r.plans).toBeNull();
    expect(r.warnings[0].message).toMatch(/sq ft/);
    expect(r.warnings[0].suggestions.length).toBeGreaterThan(0);
  });
  it('rejects floors that would contain nothing but a staircase', () => {
    const r = generateBuildingPlans({ plot: plot(40, 60, 3), requirements: req(['living', 'kitchen'], 1, 1), houseType: 'Duplex', totalFloors: 3 });
    expect(r.plans).toBeNull();
    expect(r.warnings[0].message).toMatch(/staircase/);
  });
  it('rejects zero or negative setback-consumed plots', () => {
    const r = generateBuildingPlans({ plot: plot(6, 60, 1, 'South', { f: 5, r: 3, l: 3, rt: 3 }), requirements: req(['living'], 1, 1), houseType: '1 BHK', totalFloors: 1 });
    expect(r.plans).toBeNull();
  });
});

describe('editing keeps constraints', () => {
  const c = CONFIGS[0];
  const p0 = () => gen(c).plans![0] as FloorPlanData;
  it('rejects moves outside the permitted boundary', () => {
    const p = p0();
    const room = p.rooms.find(r => r.type === 'living')!;
    const res = editRoom(p, room.id, { x: -50, y: room.y }, c.type, 1);
    expect(res.error).toMatch(/outside/);
    expect(res.plan).toBe(p);
  });
  it('rejects moves that overlap another room', () => {
    const p = p0();
    const a = p.rooms.find(r => r.type === 'living')!, b = p.rooms.find(r => r.type === 'dining')!;
    const res = editRoom(p, a.id, { x: b.x, y: b.y }, c.type, 1);
    expect(res.error).toMatch(/overlap/);
  });
  it('rejects shrinking a room below its minimum', () => {
    const p = p0();
    const bed = p.rooms.find(r => r.type === 'bedroom')!;
    expect(editRoom(p, bed.id, { width: 6, height: 6 }, c.type, 1).error).toMatch(/narrower|smaller/);
  });
  it('rebuilds doors/windows/furniture consistently after a valid resize', () => {
    const p = p0();
    const bed = p.rooms.find(r => r.name === 'Bedroom 2' || r.type === 'bedroom')!;
    const res = editRoom(p, bed.id, { width: bed.width, height: bed.height }, c.type, 1);
    expect(res.error).toBeUndefined();
    const v = validateFloorPlan(res.plan, req(c.sel, c.bed, c.bath), 0, 1, c.type);
    expect(v.errors).toEqual([]);
  });
  it('adds a room only in free space inside the permitted area', () => {
    const p = p0();
    const res = addRoom(p, 'store', 'New Room', c.type);
    if (res.error) { expect(res.error).toMatch(/free space/); return; }
    const added = res.plan.rooms.find(r => r.name === 'New Room')!;
    expect(rectInside({ x: added.x, y: added.y, w: added.width, h: added.height }, permittedRect(res.plan))).toBe(true);
    for (const o of p.rooms) expect(overlapArea({ x: added.x, y: added.y, w: added.width, h: added.height }, { x: o.x, y: o.y, w: o.width, h: o.height })).toBeLessThan(0.01);
  });
});

describe('2D / 3D / cost consistency (single source of truth)', () => {
  const c = CONFIGS[0];
  it('walls, openings and quantities all derive from the same plan data', () => {
    const plans = gen(c).plans!;
    const p = plans[0];
    // every wall piece used by BOTH renderers comes from wallPieces(plan)
    const pieces = wallPieces(p);
    const len = (w: { x1: number; y1: number; x2: number; y2: number }) => Math.abs(w.x2 - w.x1) + Math.abs(w.y2 - w.y1);
    const solid = pieces.reduce((s, w) => s + w.solid.reduce((a, [x, y]) => a + (y - x), 0), 0);
    const gaps = pieces.reduce((s, w) => s + w.gaps.reduce((a, g) => a + (g.b - g.a), 0), 0);
    const total = pieces.reduce((s, w) => s + len(w.wall), 0);
    expect(solid + gaps).toBeCloseTo(total, 3);
    // every door and window of the plan is cut into a wall (none dangling)
    const gapIds = new Set(pieces.flatMap(w => w.gaps.map(g => g.id)));
    for (const d of p.doors.filter(x => x.kind !== 'opening' || true)) expect(gapIds.has(d.id), `door ${d.id}`).toBe(true);
    for (const w of p.windows) expect(gapIds.has(w.id), `window ${w.id}`).toBe(true);
    // quantities
    const q = calculatePlanQuantities(plans)!;
    expect(q.exteriorWallLength).toBe(Math.round(p.metrics!.exteriorWallLength));
    expect(q.bricks).toBeGreaterThan(5000);
    expect(builtUpAreaFromPlans(plans)).toBe(Math.round(p.metrics!.grossArea));
    expect(q.doorCount + (p.doors.filter(d => d.kind === 'opening').length)).toBe(p.doors.length);
    expect(q.windowCount).toBe(p.windows.length);
  });
});
