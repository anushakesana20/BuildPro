import { describe, it, expect } from 'vitest';
import { generateBuildingPlans } from '../generate';
import { HOUSE_TYPES } from '@/data/constants';
import { classifyBuilding } from '../catalog';
import type { PlotDetails, ProjectRequirements } from '@/types';

/**
 * These values mirror what the React app builds (src/context/ProjectContext.tsx: defaultPlot / defaultRequirements, and
 * src/pages/HouseTypeSelection.tsx which passes HOUSE_TYPES[i].name as the house type string). The React context itself cannot be
 * imported in a plain engine test, so this guards the CONTRACT between the UI and the engine; the UI wiring was checked by reading
 * ProjectContext.generatePlans -> runGeneration -> generateBuildingPlans({ plot, requirements, houseType, totalFloors }).
 */
const uiPlot = (road: string, facing: string, floors: number): PlotDetails => ({
  length_ft: 40, width_ft: 60, floors, roadDirection: road, plotFacing: facing, location: '',
  frontSetback: 5, rearSetback: 3, leftSetback: 3, rightSetback: 3, unit: 'ft',
} as unknown as PlotDetails);
const ROOMS = ['living', 'dining', 'kitchen', 'parking', 'utility', 'pooja', 'study', 'store', 'balcony', 'family', 'guest'];
const uiReqs = (selected: string[], bedrooms: number, bathrooms: number, vastu = false): ProjectRequirements => ({
  bedrooms, bathrooms, vastu, rooms: ROOMS.map(t => ({ type: t, label: t, selected: selected.includes(t) })),
} as unknown as ProjectRequirements);
const count = (plans: { rooms: { type: string }[] }[], t: string) => plans.flatMap(p => p.rooms).filter(r => r.type === t).length;

describe('UI -> engine contract', () => {
  it('every house type the UI offers is recognised by the engine (no silent fallback to a generic strategy)', () => {
    const names = HOUSE_TYPES.map(h => h.name);
    for (const required of ['Modern House', 'Traditional Indian House', 'Duplex', 'Compact House', 'Luxury House', 'Farmhouse', 'Contemporary House', 'Kerala-Style House', 'Courtyard House']) expect(names, required).toContain(required);
    const cats = new Set(['Modern House', 'Luxury House', 'Farmhouse', 'Contemporary House', 'Kerala-Style House', 'Courtyard House', 'Compact House', 'Traditional Indian House'].map(classifyBuilding));
    expect(cats.size).toBe(8);
  });
  it('Case A with the UI defaults, on every road direction (the original engine failed East/West)', () => {
    const six = ['parking', 'utility', 'pooja', 'study', 'store', 'balcony'];
    for (const road of ['South', 'North', 'East', 'West']) {
      const r = generateBuildingPlans({ plot: uiPlot(road, 'East', 2), requirements: uiReqs(six, 3, 1), houseType: 'Contemporary House', totalFloors: 2 });
      expect(r.plans, `road ${road}: ${r.warnings[0]?.message}`).not.toBeNull();
      expect(count(r.plans!, 'bedroom')).toBe(3); expect(count(r.plans!, 'bathroom')).toBe(1);
      for (const t of ROOMS) expect(count(r.plans!, t), `${road} ${t}`).toBe(six.includes(t) ? 1 : 0);
    }
  }, 280000);
  it('Case B with the UI defaults, on every road direction', () => {
    for (const road of ['South', 'North', 'East', 'West']) {
      const r = generateBuildingPlans({ plot: uiPlot(road, 'East', 2), requirements: uiReqs([], 2, 1), houseType: 'Farmhouse', totalFloors: 2 });
      expect(r.plans, `road ${road}: ${r.warnings[0]?.message}`).not.toBeNull();
      expect(r.plans!.every(p => p.rooms.some(x => !['staircase', 'corridor', 'bathroom'].includes(x.type)))).toBe(true);
    }
  }, 280000);
  it('vastu on/off does not break either case', () => {
    for (const vastu of [false, true]) {
      expect(generateBuildingPlans({ plot: uiPlot('South', 'East', 2), requirements: uiReqs([], 2, 1, vastu), houseType: 'Farmhouse', totalFloors: 2 }).plans).not.toBeNull();
    }
  }, 120000);
});
