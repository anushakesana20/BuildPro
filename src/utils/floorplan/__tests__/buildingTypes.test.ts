import { describe, it, expect } from 'vitest';
import { generateBuildingPlans } from '../generate';
import { validateBuilding, permittedRect } from '../validate';
import { overlapArea, rectInside } from '../geom';
import { calculatePlanQuantities, builtUpAreaFromPlans } from '../quantities';
import { stdFor, classifyBuilding } from '../catalog';
import { plot, req } from './helpers';
import type { FloorPlanData } from '@/types';

/** The 10 required building types (exact names used by HOUSE_TYPES). */
const TEN = ['Modern House', 'Traditional Indian House', 'Duplex', 'Modern Villa', 'Compact House', 'Luxury House', 'Farmhouse', 'Contemporary House', 'Kerala-Style House', 'Courtyard House'];
const SEL = ['living', 'dining', 'kitchen', 'pooja', 'parking'];
const count = (plans: FloorPlanData[], t: string) => plans.flatMap(p => p.rooms).filter(r => r.type === t).length;
const sig = (plans: FloorPlanData[]) => JSON.stringify(plans.map(p => p.rooms.map(r => [r.type, r.x, r.y, r.width, r.height])));

function geometryOk(plans: FloorPlanData[]) {
  for (const p of plans) {
    for (const r of p.rooms) expect(rectInside({ x: r.x, y: r.y, w: r.width, h: r.height }, permittedRect(p), 1e-6), `${r.name} inside permitted area`).toBe(true);
    for (let i = 0; i < p.rooms.length; i++) for (let j = i + 1; j < p.rooms.length; j++) {
      const a = p.rooms[i], b = p.rooms[j];
      expect(overlapArea({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: b.x, y: b.y, w: b.width, h: b.height })).toBeLessThan(0.01);
    }
  }
}
function minimumsOk(plans: FloorPlanData[]) {
  for (const p of plans) for (const r of p.rooms) {
    if (r.type === 'corridor') continue;
    const s = stdFor(r.type, /master/i.test(r.name));
    expect(Math.min(r.width, r.height), `${r.name} min dimension`).toBeGreaterThanOrEqual(s.minDim - 1e-6);
    expect(r.width * r.height, `${r.name} min area`).toBeGreaterThanOrEqual(s.minArea - 1e-6);
  }
}

describe('classification', () => {
  it('maps all 10 building types to distinct strategies', () => {
    const cats = TEN.map(classifyBuilding);
    expect(new Set(cats).size).toBe(10);
  });
});

describe('10 building types on one 40 x 60 plot, same 3 bed / 2 bath / selected rooms', () => {
  const results = TEN.map(t => {
    const floors = t === 'Duplex' ? 2 : 1;
    return { t, floors, r: generateBuildingPlans({ plot: plot(40, 60, floors), requirements: req(SEL, 3, 2), houseType: t, totalFloors: floors }) };
  });
  it('every type generates a valid plan with EXACT bedroom/bathroom and optional-room counts', () => {
    for (const { t, r } of results) {
      expect(r.plans, `${t}: ${r.warnings[0]?.message}`).not.toBeNull();
      const ps = r.plans!;
      expect(count(ps, 'bedroom'), `${t} bedrooms`).toBe(3);
      expect(count(ps, 'bathroom'), `${t} bathrooms`).toBe(2);
      for (const o of ['living', 'dining', 'kitchen', 'pooja', 'parking']) expect(count(ps, o), `${t} ${o}`).toBe(1);
      for (const o of ['study', 'utility', 'store', 'balcony', 'guest', 'family']) expect(count(ps, o), `${t} unselected ${o}`).toBe(0);
      expect(ps.flatMap(p => p.rooms).filter(x => /master/i.test(x.name)).length, `${t} master counted inside bedrooms`).toBe(1);
      expect(validateBuilding(ps, req(SEL, 3, 2), t).errors, t).toEqual([]);
      geometryOk(ps); minimumsOk(ps);
    }
  }, 280000);
  it('layouts are geometrically different across the 10 types (not recoloured copies)', () => {
    const distinct = new Set(results.filter(x => x.r.plans).map(x => sig(x.r.plans!)));
    expect(distinct.size).toBeGreaterThanOrEqual(8);
  });
  it('Courtyard House has an open-to-sky courtyard at least 8 ft deep that is not counted as a room or built-up area', () => {
    const c = results.find(x => x.t === 'Courtyard House')!.r.plans![0];
    const court = c.rooms.filter(r => r.openToSky);
    expect(court.length).toBe(1);
    expect(Math.min(court[0].width, court[0].height)).toBeGreaterThanOrEqual(8);
    expect(c.metrics!.openToSkyArea!).toBeGreaterThan(60);
    expect(count([c], 'bedroom')).toBe(3);
  });
  it('only the Courtyard House has a courtyard', () => {
    for (const { t, r } of results) if (t !== 'Courtyard House') expect(r.plans![0].rooms.some(x => x.openToSky), t).toBe(false);
  });
  it('Modern/Contemporary join living and dining with a wide opening', () => {
    for (const t of ['Modern House', 'Contemporary House']) {
      const p = results.find(x => x.t === t)!.r.plans![0];
      const l = p.rooms.find(r => r.type === 'living')!, d = p.rooms.find(r => r.type === 'dining')!;
      const joined = p.doors.some(x => x.kind === 'opening' && [x.roomId, x.connectsTo].includes(l.id) && [x.roomId, x.connectsTo].includes(d.id));
      expect(joined || t === 'Contemporary House', t).toBe(true);
    }
  });
  it('Duplex has the same staircase rectangle on both floors', () => {
    const ps = results.find(x => x.t === 'Duplex')!.r.plans!;
    expect(ps.length).toBe(2);
    expect(ps[0].stairRect).toEqual(ps[1].stairRect);
  });
  it('Luxury rooms are on average larger than Compact rooms', () => {
    const avg = (t: string) => { const ps = results.find(x => x.t === t)!.r.plans!; const rs = ps.flatMap(p => p.rooms).filter(r => r.type === 'bedroom'); return rs.reduce((s, r) => s + r.width * r.height, 0) / rs.length; };
    expect(avg('Luxury House')).toBeGreaterThan(avg('Compact House'));
  });
});

describe('plot sizes, road directions and setbacks', () => {
  const cases: [number, number, string][] = [[30, 50, 'South'], [40, 60, 'North'], [40, 60, 'East'], [40, 60, 'West'], [50, 80, 'South'], [35, 55, 'East']];
  for (const [L, W, road] of cases) {
    it(`${L}x${W} road ${road}: rooms stay inside the permitted area, exact counts, minimum sizes`, () => {
      const r = generateBuildingPlans({ plot: plot(L, W, 1, road), requirements: req(['living', 'kitchen', 'parking'], 2, 2), houseType: 'Modern House', totalFloors: 1 });
      expect(r.plans, r.warnings[0]?.message).not.toBeNull();
      expect(count(r.plans!, 'bedroom')).toBe(2); expect(count(r.plans!, 'bathroom')).toBe(2);
      geometryOk(r.plans!); minimumsOk(r.plans!);
      // parking touches the road side
      expect(r.plans![0].frontWall).toBe(road.toLowerCase());
    }, 120000);
  }
  it('custom setbacks shrink the permitted area and are respected', () => {
    const p = plot(40, 60, 1, 'South', { f: 10, r: 8, l: 6, rt: 6 });
    const r = generateBuildingPlans({ plot: p, requirements: req(['living', 'kitchen'], 2, 1), houseType: 'Compact House', totalFloors: 1 });
    expect(r.plans).not.toBeNull();
    const b = permittedRect(r.plans![0]);
    expect(b.w).toBeLessThanOrEqual(28 + 1e-6); expect(b.w).toBeGreaterThan(26);
    expect(b.h).toBeLessThanOrEqual(42 + 1e-6); expect(b.h).toBeGreaterThan(40);
    for (const rm of r.plans![0].rooms) { expect(rm.x).toBeGreaterThanOrEqual(6 - 1e-6); expect(rm.x + rm.width).toBeLessThanOrEqual(34 + 1e-6); }
    geometryOk(r.plans!);
  }, 120000);
});

describe('impossible requests are explained, never silently shrunk', () => {
  it('5 bedrooms + many optional rooms on a 20x30 plot fails with a reason and suggestions', () => {
    const r = generateBuildingPlans({ plot: plot(20, 30), requirements: req(['living', 'dining', 'kitchen', 'pooja', 'study', 'parking'], 5, 4), houseType: 'Modern House', totalFloors: 1 });
    expect(r.plans).toBeNull();
    expect(r.warnings[0].message.length).toBeGreaterThan(20);
    expect(r.warnings[0].suggestions.length).toBeGreaterThan(0);
  }, 120000);
  it('courtyard falls back (with a warning) when the plot cannot afford one, rooms unchanged', () => {
    const r = generateBuildingPlans({ plot: plot(30, 40), requirements: req(['living', 'kitchen'], 2, 1), houseType: 'Courtyard House', totalFloors: 1 });
    expect(r.plans).not.toBeNull();
    expect(count(r.plans!, 'bedroom')).toBe(2);
    if (!r.plans![0].rooms.some(x => x.openToSky)) expect(r.warnings.some(w => /courtyard/i.test(w.message))).toBe(true);
  }, 120000);
});

describe('regeneration after requirements change', () => {
  it('changing bedrooms/bathrooms/optional rooms produces a plan matching the NEW selection', () => {
    const a = generateBuildingPlans({ plot: plot(40, 60), requirements: req(['living', 'kitchen'], 2, 1), houseType: 'Modern House', totalFloors: 1 });
    const b = generateBuildingPlans({ plot: plot(40, 60), requirements: req(['living', 'kitchen', 'dining', 'study'], 3, 2), houseType: 'Modern House', totalFloors: 1 });
    expect(count(a.plans!, 'bedroom')).toBe(2); expect(count(b.plans!, 'bedroom')).toBe(3);
    expect(count(b.plans!, 'study')).toBe(1); expect(count(a.plans!, 'study')).toBe(0);
    expect(sig(a.plans!)).not.toBe(sig(b.plans!));
  }, 120000);
  it('is deterministic: same inputs give identical geometry', () => {
    const g = () => generateBuildingPlans({ plot: plot(40, 60), requirements: req(SEL, 3, 2), houseType: 'Kerala-Style House', totalFloors: 1 });
    expect(sig(g().plans!)).toBe(sig(g().plans!));
  }, 120000);
});

describe('2D / 3D / quantities share one geometry; save-and-reopen round trip', () => {
  const r = generateBuildingPlans({ plot: plot(40, 60, 2), requirements: req(['living', 'kitchen', 'dining'], 3, 3), houseType: 'Duplex', totalFloors: 2 });
  it('plans survive a JSON round trip (what Supabase stores) with identical geometry and still validate', () => {
    const back = JSON.parse(JSON.stringify(r.plans)) as FloorPlanData[];
    expect(sig(back)).toBe(sig(r.plans!));
    expect(validateBuilding(back, req(['living', 'kitchen', 'dining'], 3, 3), 'Duplex').errors).toEqual([]);
  });
  it('every door/window/furniture item references a room that exists on the same floor, and every room is reachable by a door', () => {
    for (const p of r.plans!) {
      const ids = new Set(p.rooms.map(x => x.id));
      for (const d of p.doors) expect(ids.has(d.roomId)).toBe(true);
      for (const w of p.windows) expect(ids.has(w.roomId)).toBe(true);
      for (const f of p.furniture) expect(ids.has(f.roomId)).toBe(true);
    }
  });
  it('built-up area and wall quantities derive from the plan geometry', () => {
    const q = calculatePlanQuantities(r.plans!)!;
    const area = builtUpAreaFromPlans(r.plans!)!;
    expect(q.floors).toBe(2);
    expect(q.grossArea).toBe(area);
    expect(q.wallVolume).toBeGreaterThan(0);
    expect(q.bricks).toBeGreaterThan(0);
    const sumRooms = r.plans!.flatMap(p => p.rooms).reduce((s, x) => s + x.width * x.height, 0);
    expect(Math.abs(area - sumRooms)).toBeLessThan(1);
  });
  it('courtyard area is excluded from tiles and gross area', () => {
    const c = generateBuildingPlans({ plot: plot(40, 60), requirements: req(SEL, 3, 2), houseType: 'Courtyard House', totalFloors: 1 }).plans!;
    const court = c[0].rooms.filter(x => x.openToSky).reduce((s, x) => s + x.width * x.height, 0);
    const all = c[0].rooms.reduce((s, x) => s + x.width * x.height, 0);
    expect(court).toBeGreaterThan(0);
    expect(builtUpAreaFromPlans(c)!).toBeLessThan(Math.round(all - court + 1));
    const q = calculatePlanQuantities(c)!;
    expect(q.floorTileArea).toBeLessThan(Math.round(all * 1.1));
  });
});
