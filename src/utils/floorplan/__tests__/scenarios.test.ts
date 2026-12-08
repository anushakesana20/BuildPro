import { describe, it, expect } from 'vitest';
import { generateBuildingPlans } from '../generate';
import { validateBuilding, permittedRect } from '../validate';
import { overlapArea, rectInside } from '../geom';
import { plot, req } from './helpers';
import type { FloorPlanData } from '@/types';

const sig = (plans: FloorPlanData[]) => JSON.stringify(plans.map(p => p.rooms.map(r => [r.type, r.x, r.y, r.width, r.height])));
const count = (plans: FloorPlanData[], type: string) => plans.flatMap(p => p.rooms).filter(r => r.type === type).length;

function expectGeometryValid(plans: FloorPlanData[]) {
  for (const p of plans) {
    for (const r of p.rooms) expect(rectInside({ x: r.x, y: r.y, w: r.width, h: r.height }, permittedRect(p), 1e-6), r.name).toBe(true);
    for (let i = 0; i < p.rooms.length; i++) for (let j = i + 1; j < p.rooms.length; j++) {
      const a = p.rooms[i], b = p.rooms[j];
      expect(overlapArea({ x: a.x, y: a.y, w: a.width, h: a.height }, { x: b.x, y: b.y, w: b.width, h: b.height })).toBeLessThan(0.01);
    }
  }
}

describe('house type changes the layout (40x60, same selections)', () => {
  const sel = ['living', 'dining', 'kitchen', 'pooja', 'parking'];
  const types = ['Compact House', 'Modern House', 'Traditional Indian House', '3 BHK', 'Rental / Investment House'];
  const out = types.map(t => ({ t, r: generateBuildingPlans({ plot: plot(40, 60), requirements: req(sel, 2, 2), houseType: t, totalFloors: 1 }) }));
  it('all generate and validate', () => {
    for (const o of out) {
      expect(o.r.plans, `${o.t}: ${o.r.warnings[0]?.message}`).not.toBeNull();
      expect(validateBuilding(o.r.plans!, req(sel, 2, 2), o.t).errors).toEqual([]);
    }
  }, 120000);
  it('produces at least 4 geometrically different layouts across 5 house types', () => {
    expect(new Set(out.map(o => sig(o.r.plans!))).size).toBeGreaterThanOrEqual(4);
  }, 120000);
  it('modern is open-plan: living and dining are joined by a wide opening', () => {
    const p = out[1].r.plans![0];
    const l = p.rooms.find(r => r.type === 'living')!, d = p.rooms.find(r => r.type === 'dining')!;
    expect(p.doors.some(x => x.kind === 'opening' && [x.roomId, x.connectsTo].includes(l.id) && [x.roomId, x.connectsTo].includes(d.id))).toBe(true);
  }, 120000);
});

describe('user acceptance scenarios on a 30 x 50 ft plot', () => {
  const A = { selected: ['living', 'kitchen'], bed: 2, bath: 1, type: 'Compact House', floors: 1 };
  const B = { selected: ['living', 'kitchen', 'pooja'], bed: 3, bath: 2, type: 'Modern Villa', floors: 1 };
  const C = { selected: ['living', 'kitchen'], bed: 3, bath: 3, type: 'Duplex', floors: 2 };
  const gen = (s: typeof A) => generateBuildingPlans({ plot: plot(30, 50, s.floors), requirements: req(s.selected, s.bed, s.bath), houseType: s.type, totalFloors: s.floors });
  const ra = gen(A), rb = gen(B), rc = gen(C);

  it('Test A: compact, 1 floor, 2 bed, 1 bath, kitchen + living, no pooja', () => {
    expect(ra.plans, ra.warnings[0]?.message).not.toBeNull();
    const ps = ra.plans!;
    expect(ps.length).toBe(1);
    expect(count(ps, 'bedroom')).toBe(2); expect(count(ps, 'bathroom')).toBe(1);
    expect(count(ps, 'kitchen')).toBe(1); expect(count(ps, 'living')).toBe(1);
    for (const t of ['pooja', 'dining', 'study', 'utility', 'store', 'balcony', 'parking', 'guest', 'family', 'staircase']) expect(count(ps, t), t).toBe(0);
    expectGeometryValid(ps);
    expect(validateBuilding(ps, req(A.selected, A.bed, A.bath), A.type).errors).toEqual([]);
  }, 120000);

  it('Test B: modern, 1 floor, 3 bed, 2 bath, kitchen + living + pooja', () => {
    expect(rb.plans, rb.warnings[0]?.message).not.toBeNull();
    const ps = rb.plans!;
    expect(count(ps, 'bedroom')).toBe(3); expect(count(ps, 'bathroom')).toBe(2);
    expect(count(ps, 'pooja')).toBe(1); expect(count(ps, 'kitchen')).toBe(1); expect(count(ps, 'living')).toBe(1);
    for (const t of ['dining', 'study', 'utility', 'store', 'balcony', 'parking', 'guest', 'family', 'staircase']) expect(count(ps, t), t).toBe(0);
    expectGeometryValid(ps);
    expect(validateBuilding(ps, req(B.selected, B.bed, B.bath), B.type).errors).toEqual([]);
  }, 120000);

  it('Test C: duplex, 2 floors, 3 bed, 3 bath, staircase on both floors in the same place', () => {
    expect(rc.plans, rc.warnings[0]?.message).not.toBeNull();
    const ps = rc.plans!;
    expect(ps.length).toBe(2);
    expect(count(ps, 'bedroom')).toBe(3); expect(count(ps, 'bathroom')).toBe(3);
    expect(count(ps, 'kitchen')).toBe(1); expect(count(ps, 'living')).toBe(1);
    expect(ps[0].rooms.filter(r => r.type === 'staircase').length).toBe(1);
    expect(ps[1].rooms.filter(r => r.type === 'staircase').length).toBe(1);
    expect(ps[0].stairRect).toEqual(ps[1].stairRect);
    expect(sig([ps[0]])).not.toBe(sig([ps[1]]));          // floors are not copies
    expectGeometryValid(ps);
    expect(validateBuilding(ps, req(C.selected, C.bed, C.bath), C.type).errors).toEqual([]);
  }, 120000);

  it('layouts differ when the requirements differ', () => {
    const s = new Set([sig(ra.plans!), sig(rb.plans!), sig(rc.plans!)]);
    expect(s.size).toBe(3);
  }, 120000);
});
