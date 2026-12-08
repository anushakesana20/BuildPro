import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { generateBuildingPlans } from '../generate';
import { renderHouseViews, buildModel } from '@/utils/render/houseViews';
import { styleSpecFor } from '@/utils/render/houseStyle';
import { HOUSE_TYPES } from '@/data/constants';
import { HOUSE_GALLERY } from '@/data/houseGallery.generated';
import { plot, req } from './helpers';

const ROOT = process.cwd();
const CORE = ['Modern House', 'Traditional Indian House', 'Duplex', 'Modern Villa', 'Compact House', 'Luxury House', 'Farmhouse', 'Contemporary House', 'Kerala-Style House', 'Courtyard House'];
const SEL = ['living', 'dining', 'kitchen', 'parking', 'pooja'];
const gen = (type: string, road = 'South', floors = type === 'Duplex' ? 2 : 1, bed = 3, bath = 2) => {
  const r = generateBuildingPlans({ plot: plot(40, 60, floors, road), requirements: req(SEL, bed, bath), houseType: type, totalFloors: floors });
  expect(r.plans, `${type}/${road}: ${r.warnings[0]?.message}`).not.toBeNull();
  return r.plans!;
};
const sigOf = (svgs: string[]) => new Set(svgs).size;

describe('generated house views come from the plan geometry', () => {
  const plansByType = new Map(CORE.map(t => [t, gen(t)]));
  const views = new Map(CORE.map(t => [t, renderHouseViews(plansByType.get(t)!, t)]));

  it('every core type yields all six views, as well-formed SVG without NaN/undefined', () => {
    for (const t of CORE) {
      const vs = views.get(t)!;
      expect(vs.map(v => v.id).sort(), t).toEqual(['front', 'left', 'perspective', 'rear', 'right', 'top']);
      for (const v of vs) {
        expect(v.svg.startsWith('<svg'), `${t}/${v.id}`).toBe(true);
        expect(v.svg.endsWith('</svg>')).toBe(true);
        expect(/NaN|undefined|Infinity/.test(v.svg), `${t}/${v.id} contains an invalid number`).toBe(false);
        expect((v.svg.match(/<svg/g) ?? []).length).toBe(1);
      }
    }
  }, 120000);
  it('the ten building types render ten different perspectives (not recoloured copies of one drawing)', () => {
    expect(sigOf(CORE.map(t => views.get(t)!.find(v => v.id === 'perspective')!.svg))).toBe(10);
    // ...and different geometry, not only colours: compare the structure with all colours removed
    const stripColours = (s: string) => s.replace(/#[0-9a-fA-F]{6}/g, '#');
    expect(sigOf(CORE.map(t => stripColours(views.get(t)!.find(v => v.id === 'perspective')!.svg)))).toBeGreaterThanOrEqual(8);
  });
  it('roof shape follows the style: flat / hip / gable', () => {
    expect(styleSpecFor('Kerala-Style House').roof).toBe('gable');
    expect(styleSpecFor('Farmhouse').roof).toBe('gable');
    expect(styleSpecFor('Traditional Indian House').roof).toBe('hip');
    expect(styleSpecFor('Modern Villa').roof).toBe('hip');
    for (const t of ['Modern House', 'Contemporary House', 'Luxury House', 'Compact House', 'Duplex', 'Courtyard House']) expect(styleSpecFor(t).roof, t).toBe('flat');
  });
  it('only the Courtyard House shows a courtyard, and it is a real hole taken from the plan', () => {
    for (const t of CORE) {
      const top = views.get(t)!.find(v => v.id === 'top')!.svg;
      expect(top.includes('Courtyard'), t).toBe(t === 'Courtyard House');
    }
    const m = buildModel(plansByType.get('Courtyard House')!)!;
    expect(m.rooms.filter(r => r.open).length).toBe(1);
  });
  it('the duplex shows two storeys, the others one', () => {
    expect(buildModel(plansByType.get('Duplex')!)!.floors).toBe(2);
    expect(buildModel(plansByType.get('Modern House')!)!.floors).toBe(1);
  });
});

describe('view model == plan geometry (same data as 2D, 3D and quantities)', () => {
  it('room count and total room area per floor are preserved by the rotation, for every road direction', () => {
    for (const road of ['South', 'North', 'East', 'West']) {
      const plans = gen('Modern House', road);
      const m = buildModel(plans)!;
      plans.forEach((p, f) => {
        const mine = m.rooms.filter(r => r.floor === f);
        expect(mine.length, `${road} floor ${f}`).toBe(p.rooms.length);
        const a1 = p.rooms.reduce((s, r) => s + r.width * r.height, 0), a2 = mine.reduce((s, r) => s + r.w * r.h, 0);
        expect(Math.abs(a1 - a2), `${road} area`).toBeLessThan(0.01);
      });
    }
  }, 120000);
  it('the front elevation is the road side: the main door appears there for every road direction', () => {
    for (const road of ['South', 'North', 'East', 'West']) {
      const plans = gen('Modern House', road);
      const m = buildModel(plans)!;
      expect(m.openings.some(o => o.kind === 'main' && o.side === 'south'), `${road}: main door on the front facade`).toBe(true);
      const front = renderHouseViews(plans, 'Modern House').find(v => v.id === 'front')!.svg;
      expect(front.includes('#7a4a2b'), `${road}: door drawn`).toBe(true);
    }
  }, 120000);
  it('every window in a plan facade is drawn exactly once on that elevation', () => {
    const plans = gen('Contemporary House');
    const m = buildModel(plans)!;
    for (const [side, id] of [['south', 'front'], ['east', 'right'], ['north', 'rear'], ['west', 'left']] as const) {
      const svg = renderHouseViews(plans, 'Contemporary House').find(v => v.id === id)!.svg;
      const drawn = (svg.match(/fill="#7fb4d6"/g) ?? []).length;
      expect(drawn, `${id}: windows`).toBe(m.openings.filter(o => o.side === side && o.kind === 'window').length);
    }
  }, 120000);
  it('views are not stale: changing the requirements changes the drawing', () => {
    const a = renderHouseViews(gen('Modern House', 'South', 1, 2, 1), 'Modern House').find(v => v.id === 'top')!.svg;
    const b = renderHouseViews(gen('Modern House', 'South', 1, 3, 2), 'Modern House').find(v => v.id === 'top')!.svg;
    expect(a).not.toBe(b);
  }, 120000);
});

describe('local house image assets', () => {
  it('every building type in the app has a gallery entry whose files all exist on disk', () => {
    for (const h of HOUSE_TYPES) {
      const g = HOUSE_GALLERY[h.name];
      expect(g, `${h.name} has a gallery`).toBeDefined();
      expect(g.views.length, `${h.name} views`).toBeGreaterThan(0);
      for (const v of g.views) expect(fs.existsSync(path.join(ROOT, 'public', v.src)), `${h.name}: ${v.src} exists`).toBe(true);
    }
  });
  it('card images are local files (no remote links) and exist', () => {
    for (const h of HOUSE_TYPES) {
      expect(/^https?:/.test(h.image), `${h.name} must not use a remote image`).toBe(false);
      expect(fs.existsSync(path.join(ROOT, 'public', h.image)), `${h.name}: ${h.image}`).toBe(true);
    }
  });
  it('no image is reused: every file in the gallery is unique', () => {
    const hashes = new Map<string, string>();
    for (const g of Object.values(HOUSE_GALLERY)) for (const v of g.views) {
      const h = crypto.createHash('md5').update(fs.readFileSync(path.join(ROOT, 'public', v.src))).digest('hex');
      expect(hashes.has(h), `${v.src} duplicates ${hashes.get(h)}`).toBe(false);
      hashes.set(h, v.src);
    }
  });
  it('attribution file exists and states the images are generated, not photographs', () => {
    const t = fs.readFileSync(path.join(ROOT, 'public/images/houses/ATTRIBUTION.md'), 'utf8');
    expect(t).toMatch(/generated illustrations/i); expect(t).toMatch(/not photographs/i);
  });
});
