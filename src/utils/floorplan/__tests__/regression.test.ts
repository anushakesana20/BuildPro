import { describe, it, expect } from 'vitest';
import { generateBuildingPlans } from '../generate';
import { validateBuilding, permittedRect } from '../validate';
import { overlapArea, rectInside } from '../geom';
import { stdFor } from '../catalog';
import { analyzeFeasibility } from '../feasibility';
import { buildPrograms } from '../program';
import { buildPlotFrame } from '../frame';
import { classifyBuilding, strategyFor } from '../catalog';
import { plot, req } from './helpers';
import type { FloorPlanData } from '@/types';

const cnt = (ps: FloorPlanData[], t: string) => ps.flatMap(p => p.rooms).filter(r => r.type === t).length;
const usableRooms = (p: FloorPlanData) => p.rooms.filter(r => !['staircase', 'corridor', 'bathroom'].includes(r.type)).length;

function assertSound(ps: FloorPlanData[], bed: number, bath: number, selected: string[], floors: number, houseType: string) {
  expect(ps.length).toBe(floors);
  expect(cnt(ps, 'bedroom')).toBe(bed);
  expect(cnt(ps, 'bathroom')).toBe(bath);
  for (const t of ['living', 'dining', 'kitchen', 'pooja', 'study', 'utility', 'store', 'balcony', 'parking', 'guest', 'family']) {
    expect(cnt(ps, t), `${t} count`).toBe(selected.includes(t) ? 1 : 0);
  }
  ps.forEach((p, f) => {
    if (floors > 1) expect(usableRooms(p), `floor ${f + 1} must hold a usable room, not just a staircase`).toBeGreaterThan(0);
    for (const r of p.rooms) {
      expect(rectInside({ x: r.x, y: r.y, w: r.width, h: r.height }, permittedRect(p), 1e-6), `${r.name} inside buildable area`).toBe(true);
      if (r.type !== 'corridor') {
        const s = stdFor(r.type, /master/i.test(r.name));
        expect(Math.min(r.width, r.height), `${r.name} min dimension`).toBeGreaterThanOrEqual(s.minDim - 1e-6);
        expect(r.width * r.height, `${r.name} min area`).toBeGreaterThanOrEqual(s.minArea - 1e-6);
      }
    }
    for (let i = 0; i < p.rooms.length; i++) for (let j = i + 1; j < p.rooms.length; j++) {
      const a = p.rooms[i], b = p.rooms[j];
      expect(overlapArea({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: b.x, y: b.y, w: b.width, h: b.height })).toBeLessThan(0.01);
    }
    if (f > 0) expect(p.stairRect).toEqual(ps[0].stairRect);
  });
  expect(validateBuilding(ps, req(selected, bed, bath), houseType).errors).toEqual([]);
}

describe('REGRESSION CASE A: Contemporary 40x60, 2 floors, 3 bed / 1 bath, parking+utility+pooja+study+store+balcony', () => {
  const sel = ['parking', 'utility', 'pooja', 'study', 'store', 'balcony'];
  it('generates a sound two-floor building (previously: area/balance failure)', () => {
    const r = generateBuildingPlans({ plot: plot(40, 60, 2), requirements: req(sel, 3, 1), houseType: 'Contemporary House', totalFloors: 2 });
    expect(r.plans, r.warnings[0]?.message).not.toBeNull();
    assertSound(r.plans!, 3, 1, sel, 2, 'Contemporary House');
  }, 120000);
  it('also works with living + kitchen + dining added (the usual UI defaults)', () => {
    const s2 = [...sel, 'living', 'kitchen', 'dining'];
    const r = generateBuildingPlans({ plot: plot(40, 60, 2), requirements: req(s2, 3, 1), houseType: 'Contemporary House', totalFloors: 2 });
    expect(r.plans, r.warnings[0]?.message).not.toBeNull();
    assertSound(r.plans!, 3, 1, s2, 2, 'Contemporary House');
  }, 120000);
});

describe('REGRESSION CASE B: Farmhouse, 2 floors, 2 bed / 1 bath, nothing else (previously: first floor only a staircase)', () => {
  for (const [L, W] of [[30, 50], [40, 60], [50, 80]] as const) {
    it(`${L} x ${W}: both floors hold a usable room and the bathroom is on a floor with a bedroom`, () => {
      const r = generateBuildingPlans({ plot: plot(L, W, 2), requirements: req([], 2, 1), houseType: 'Farmhouse', totalFloors: 2 });
      expect(r.plans, r.warnings[0]?.message).not.toBeNull();
      assertSound(r.plans!, 2, 1, [], 2, 'Farmhouse');
      r.plans!.forEach(p => { if (p.rooms.some(x => x.type === 'bathroom')) expect(p.rooms.some(x => x.type === 'bedroom')).toBe(true); });
    }, 120000);
  }
});

describe('floor distribution', () => {
  it('3 bed / 2 bath, nothing else, 2 floors (Traditional, West road) is generated', () => {
    const r = generateBuildingPlans({ plot: plot(40, 60, 2, 'West'), requirements: req([], 3, 2), houseType: 'Traditional Indian House', totalFloors: 2 });
    expect(r.plans, r.warnings[0]?.message).not.toBeNull();
    assertSound(r.plans!, 3, 2, [], 2, 'Traditional Indian House');
  }, 120000);
  it('1 bed / 1 bath on 2 floors is refused with an explanation (no usable room for the second floor)', () => {
    const r = generateBuildingPlans({ plot: plot(40, 60, 2), requirements: req([], 1, 1), houseType: 'Duplex House', totalFloors: 2 });
    expect(r.plans).toBeNull();
    expect(r.warnings[0].message).toMatch(/floor/i);
    expect(r.warnings[0].suggestions.length).toBeGreaterThan(0);
  });
  it('3 floors with too few rooms is refused, never padded with invented rooms', () => {
    const r = generateBuildingPlans({ plot: plot(40, 60, 3), requirements: req(['living', 'kitchen'], 1, 1), houseType: 'Villa', totalFloors: 3 });
    expect(r.plans).toBeNull();
    expect(r.warnings[0].message).toMatch(/never duplicated or invented/i);
  });
});

describe('genuine infeasibility is explained with numbers and alternatives', () => {
  it('20 x 30 plot cannot host 4 bedrooms + many rooms', () => {
    const sel = ['living', 'dining', 'kitchen', 'parking', 'pooja', 'study'];
    const r = generateBuildingPlans({ plot: plot(20, 30), requirements: req(sel, 4, 3), houseType: 'Modern House', totalFloors: 1 });
    expect(r.plans).toBeNull();
    const w = r.warnings[0];
    expect(w.message).toMatch(/\d+ sq ft/);
    expect(w.message).toMatch(/usable buildable area|buildable area/i);
    expect(w.suggestions.some(s => /Deselect|Reduce|Add a floor|plot/i.test(s))).toBe(true);
    const fr = buildPlotFrame(plot(20, 30));
    const cat = classifyBuilding('Modern House');
    const progs = buildPrograms(req(sel, 4, 3), 1, cat, strategyFor(cat), fr.buildable.width * fr.buildable.height);
    expect(analyzeFeasibility(progs, fr.buildable.width, fr.buildable.height).verdict).toBe('impossible');
  }, 120000);
});

describe('no stale layout after inputs change', () => {
  it('regenerating with a new floor count / bedroom count gives a plan for the NEW inputs', () => {
    const a = generateBuildingPlans({ plot: plot(40, 60, 1), requirements: req(['living', 'kitchen'], 2, 1), houseType: 'Modern House', totalFloors: 1 });
    const b = generateBuildingPlans({ plot: plot(40, 60, 2), requirements: req(['living', 'kitchen'], 3, 2), houseType: 'Modern House', totalFloors: 2 });
    expect(a.plans!.length).toBe(1); expect(b.plans!.length).toBe(2);
    expect(cnt(b.plans!, 'bedroom')).toBe(3);
    expect(b.plans!.every(p => p.rooms.every(r => !a.plans![0].rooms.some(q => q.id === r.id && q.floor !== r.floor)))).toBe(true);
  }, 120000);
});
