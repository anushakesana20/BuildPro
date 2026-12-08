import { describe, expect, it } from 'vitest';
import { cameraPose, normalizeCameraView, type Side } from '../cameraViews';

const target: [number, number, number] = [20, 6, 30];
const rel = (v: string, road: Side) => { const p = cameraPose(v, target, 50, road).position; return [p[0] - target[0], p[1] - target[1], p[2] - target[2]]; };
const roads: Side[] = ['south', 'north', 'east', 'west'];

describe('3D camera views (one model, camera only)', () => {
  it('every pose looks at the same target (the model never changes)', () => {
    for (const road of roads) for (const v of ['front', 'rear', 'left', 'right', 'top', 'perspective', 'reset'])
      expect(cameraPose(v, target, 50, road).target).toEqual(target);
  });
  it('front is on the road side, rear opposite, for every road direction', () => {
    const out: Record<Side, [number, number]> = { south: [0, 1], north: [0, -1], east: [1, 0], west: [-1, 0] };
    for (const road of roads) {
      const f = rel('front', road), r = rel('rear', road);
      expect(Math.sign(f[0])).toBe(out[road][0]); expect(Math.sign(f[2])).toBe(out[road][1]);
      expect(r[0]).toBeCloseTo(-f[0]); expect(r[2]).toBeCloseTo(-f[2]);
    }
  });
  it('right/left are the viewer\'s right/left when facing the front (south road: right = east)', () => {
    expect(rel('right', 'south')[0]).toBeGreaterThan(0); expect(rel('left', 'south')[0]).toBeLessThan(0);
    expect(rel('right', 'north')[0]).toBeLessThan(0);   // facing south, right hand is west
    expect(rel('right', 'east')[2]).toBeLessThan(0);    // facing west, right hand is north
    expect(rel('right', 'west')[2]).toBeGreaterThan(0); // facing east, right hand is south
  });
  it('side views are perpendicular to the front and all at the same distance', () => {
    for (const road of roads) {
      const f = rel('front', road), r = rel('right', road), l = rel('left', road);
      expect(f[0] * r[0] + f[2] * r[2]).toBeCloseTo(0);
      expect(Math.hypot(f[0], f[2])).toBeCloseTo(Math.hypot(r[0], r[2]));
      expect(l[0]).toBeCloseTo(-r[0]); expect(l[2]).toBeCloseTo(-r[2]);
    }
  });
  it('top is straight above; perspective is raised and offset from the front-right corner', () => {
    for (const road of roads) {
      const t = rel('top', road); expect(t[1]).toBeGreaterThan(50); expect(Math.hypot(t[0], t[2])).toBeLessThan(0.1);
      const p = rel('perspective', road), f = rel('front', road), r = rel('right', road);
      expect(p[1]).toBeGreaterThan(0);
      expect(p[0] * f[0] + p[2] * f[2]).toBeGreaterThan(0); expect(p[0] * r[0] + p[2] * r[2]).toBeGreaterThan(0);
    }
  });
  it('accepts the legacy ids and falls back to perspective for unknown ids', () => {
    expect(normalizeCameraView('back')).toBe('rear'); expect(normalizeCameraView('isometric')).toBe('perspective');
    expect(normalizeCameraView('nonsense')).toBe('perspective');
  });
});
