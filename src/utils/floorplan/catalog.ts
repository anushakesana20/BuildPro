/**
 * Planning standards. All lengths in feet, areas in sq ft.
 * These are conventional residential planning targets (loosely based on common
 * Indian practice) — NOT a statement of any local building-code minimum.
 */

export type Zone = 'public' | 'private' | 'service' | 'circulation' | 'exterior';
export type BuildingCategory =
  | 'independent' | 'duplex' | 'villa' | 'apartment' | 'traditional' | 'compact' | 'rental' | 'modern'
  | 'luxury' | 'farmhouse' | 'contemporary' | 'kerala' | 'courtyard';

export interface RoomStd {
  minArea: number; idealArea: number; maxArea: number;
  /** Smallest permitted dimension (both width and depth must be >= this). */
  minDim: number;
  maxAspect: number;
  /** Extra constraints on the depth (distance from road) and width (across frontage). */
  minDepth?: number; maxDepth: number; minWidth?: number;
  zone: Zone;
  /** Preferred depth position 0 (front) .. 1 (rear) and the tolerance in which it may be placed. */
  pref: number; tol: number;
  /** hard: must have an exterior wall (daylight/ventilation); soft: preferred; none. */
  exterior: 'hard' | 'soft' | 'none';
  color: string;
}

const STD: Record<string, RoomStd> = {
  living:   { minArea: 130, idealArea: 190, maxArea: 340, minDim: 10, maxAspect: 1.9, maxDepth: 20, zone: 'public',  pref: 0.12, tol: 0.45, exterior: 'hard', color: '#dbeafe' },
  dining:   { minArea: 80,  idealArea: 115, maxArea: 190, minDim: 8,  maxAspect: 1.8, maxDepth: 15, zone: 'public',  pref: 0.35, tol: 0.5,  exterior: 'soft', color: '#fef3c7' },
  kitchen:  { minArea: 72,  idealArea: 100, maxArea: 170, minDim: 7,  maxAspect: 2.0, maxDepth: 13, zone: 'service', pref: 0.5,  tol: 0.55, exterior: 'hard', color: '#fce7e7' },
  bedroom:  { minArea: 100, idealArea: 135, maxArea: 210, minDim: 9.5, maxAspect: 1.6, maxDepth: 16, zone: 'private', pref: 0.9,  tol: 0.5,  exterior: 'hard', color: '#dcfce7' },
  master:   { minArea: 120, idealArea: 165, maxArea: 260, minDim: 10, maxAspect: 1.7, maxDepth: 17, zone: 'private', pref: 0.92, tol: 0.5,  exterior: 'hard', color: '#dcfce7' },
  bathroom: { minArea: 28,  idealArea: 40,  maxArea: 60,  minDim: 4.5, maxAspect: 2.2, maxDepth: 10, zone: 'private', pref: 0.75, tol: 0.5,  exterior: 'soft', color: '#cffafe' },
  pooja:    { minArea: 16,  idealArea: 24,  maxArea: 40,  minDim: 4,  maxAspect: 1.8, maxDepth: 7,  zone: 'public',  pref: 0.3,  tol: 0.6,  exterior: 'none', color: '#fef9c3' },
  study:    { minArea: 64,  idealArea: 90,  maxArea: 130, minDim: 7,  maxAspect: 1.8, maxDepth: 13, zone: 'private', pref: 0.8,  tol: 0.6,  exterior: 'hard', color: '#ede9fe' },
  store:    { minArea: 24,  idealArea: 40,  maxArea: 70,  minDim: 4.5, maxAspect: 2.2, maxDepth: 11, zone: 'service', pref: 0.55, tol: 0.6,  exterior: 'none', color: '#f5f5f4' },
  utility:  { minArea: 20,  idealArea: 35,  maxArea: 60,  minDim: 4,  maxAspect: 2.4, maxDepth: 9,  zone: 'service', pref: 0.5,  tol: 0.6,  exterior: 'soft', color: '#f0f0f5' },
  parking:  { minArea: 150, idealArea: 190, maxArea: 260, minDim: 9.5, maxAspect: 2.3, maxDepth: 22, minWidth: 9.5, zone: 'exterior', pref: 0.0, tol: 0.0, exterior: 'none', color: '#e7e5e4' },
  family:   { minArea: 110, idealArea: 160, maxArea: 240, minDim: 10, maxAspect: 1.8, maxDepth: 17, zone: 'public',  pref: 0.55, tol: 0.5,  exterior: 'hard', color: '#d1fae5' },
  guest:    { minArea: 100, idealArea: 125, maxArea: 190, minDim: 9.5, maxAspect: 1.7, maxDepth: 15, zone: 'public',  pref: 0.3,  tol: 0.5,  exterior: 'hard', color: '#ecfccb' },
  balcony:  { minArea: 24,  idealArea: 40,  maxArea: 100, minDim: 4,  maxAspect: 6,   maxDepth: 7,  zone: 'exterior', pref: 0.1, tol: 0.5,  exterior: 'hard', color: '#ccfbf1' },
  staircase:{ minArea: 80,  idealArea: 88,  maxArea: 100, minDim: 7.5, maxAspect: 1.7, maxDepth: 12, zone: 'circulation', pref: 0.5, tol: 0.6, exterior: 'none', color: '#e7e5e4' },
  courtyard:{ minArea: 0,   idealArea: 0,   maxArea: 1e9, minDim: 8, maxAspect: 99, maxDepth: 14, zone: 'circulation', pref: 0.5, tol: 1, exterior: 'none', color: '#dcfce7' },
  corridor: { minArea: 0,   idealArea: 0,   maxArea: 1e9, minDim: 4, maxAspect: 99, maxDepth: 5,  zone: 'circulation', pref: 0.5, tol: 1, exterior: 'none', color: '#fafaf9' },
};

export function stdFor(type: string, master = false): RoomStd {
  if (type === 'bedroom' && master) return STD.master;
  return STD[type] ?? STD.store;
}

export const HABITABLE = new Set(['living', 'dining', 'kitchen', 'bedroom', 'guest', 'study', 'family']);

export interface Strategy {
  category: BuildingCategory;
  sizeScale: number;       // scales ideal areas (never the hard minimums)
  circulationAllowance: number; // footprint area allowance for passages
  passageWeight: number;   // penalty per sq ft of dedicated corridor
  hubBedroomPenalty: number; // privacy penalty: bedroom door opening directly into living/dining
  vastuWeight: number;
  poojaNearEntrance: number;
  stairNearEntrance: number;
  separateUpperEntrance: boolean;
  bedroomsRearBonus: number;
  /** Open-plan bonus for a wide living–dining opening and a kitchen that serves the dining/living area. */
  openPlan: number;
  /** Bonus for the living room acting as the hub that several rooms open from (central hall). */
  livingHub: number;
  /** Multiplier for window widths (large glazing in modern houses). */
  windowScale: number;
  /** Share of the buildable area the footprint should reach when the rooms' maximum sizes allow it (never exceeds those maxima). */
  utilisationTarget: number;
  /** Preferred frontage ÷ depth of the footprint (wide spread-out house vs deep narrow one). */
  shapePref: number;
  /** Reward for using more of the buildable area (luxury/villa spread out, compact stays tight). */
  utilWeight: number;
  /**
   * When set, ground floor MUST contain a full-width open-to-sky central band (courtyard) of this
   * thickness range (ft). The band is carried by the solver's passage strip, so rooms open onto it.
   */
  courtyard?: { lo: number; hi: number; ideal: number };
}

export function strategyFor(cat: BuildingCategory): Strategy {
  const base: Strategy = {
    category: cat, sizeScale: 1, circulationAllowance: 0.1, passageWeight: 0.012, hubBedroomPenalty: 2.5,
    vastuWeight: 1, poojaNearEntrance: 0, stairNearEntrance: 0, separateUpperEntrance: false, bedroomsRearBonus: 1,
    openPlan: 0, livingHub: 0, windowScale: 1, utilisationTarget: 0.78, shapePref: 0.8, utilWeight: 0.8,
  };
  switch (cat) {
    case 'compact': // tight, open plan, no corridor unless needed, small circulation
      return { ...base, utilWeight: 0.2, shapePref: 0.65, sizeScale: 0.92, circulationAllowance: 0.06, passageWeight: 0.03, hubBedroomPenalty: 0.8, utilisationTarget: 0.7 };
    case 'modern': // open living–dining–kitchen, generous glazing, slightly larger public rooms
      return { ...base, shapePref: 0.6, sizeScale: 1.08, circulationAllowance: 0.09, passageWeight: 0.015, hubBedroomPenalty: 2.2, openPlan: 2.2, windowScale: 1.3 };
    case 'villa': // generous, formal separation of zones, dedicated passage
      return { ...base, utilWeight: 5, shapePref: 1.0, utilisationTarget: 0.85, sizeScale: 1.12, circulationAllowance: 0.12, passageWeight: 0.006, hubBedroomPenalty: 3.5, bedroomsRearBonus: 1.5 };
    case 'duplex':
      return { ...base, shapePref: 0.75, sizeScale: 1.0, circulationAllowance: 0.09, stairNearEntrance: 1.5 };
    case 'traditional': // central hall (living) with rooms around it, pooja near the entrance, Vastu-weighted
      return { ...base, shapePref: 0.95, sizeScale: 1.0, circulationAllowance: 0.07, passageWeight: 0.025, hubBedroomPenalty: 0.6, vastuWeight: 1.8, poojaNearEntrance: 2, livingHub: 1.6 };
    case 'luxury': // largest rooms, dedicated passage for strict privacy, large glazing
      return { ...base, utilWeight: 8, shapePref: 0.85, utilisationTarget: 0.9, sizeScale: 1.2, circulationAllowance: 0.13, passageWeight: 0.004, hubBedroomPenalty: 4, bedroomsRearBonus: 1.8, windowScale: 1.4, openPlan: 0.8 };
    case 'farmhouse': // spread-out, living-hub plan with generous windows toward the garden; no tight corridors
      return { ...base, utilWeight: 3, shapePref: 1.5, utilisationTarget: 0.85, sizeScale: 1.1, circulationAllowance: 0.08, passageWeight: 0.03, hubBedroomPenalty: 0.8, livingHub: 1.1, windowScale: 1.25, bedroomsRearBonus: 0.5 };
    case 'contemporary': // flexible connected spaces: open living/dining/kitchen, bedrooms may open off the hub
      return { ...base, shapePref: 0.62, sizeScale: 1.03, circulationAllowance: 0.07, passageWeight: 0.025, hubBedroomPenalty: 1.2, openPlan: 1.4, livingHub: 0.6, windowScale: 1.2 };
    case 'kerala': // central hall (nadumuttam-style), rooms around it, pooja near the entrance, deep verandah in front
      return { ...base, shapePref: 1.25, sizeScale: 1.0, circulationAllowance: 0.07, passageWeight: 0.03, hubBedroomPenalty: 0.5, vastuWeight: 1.5, poojaNearEntrance: 1.5, livingHub: 1.8, windowScale: 1.1 };
    case 'courtyard': // open central court with rooms around it; every room gets light from the court
      return { ...base, utilWeight: 3, shapePref: 0.7, utilisationTarget: 0.88, sizeScale: 1.0, circulationAllowance: 0.2, passageWeight: -0.004, hubBedroomPenalty: 0.4, courtyard: { lo: 8, hi: 12, ideal: 9 } };
    case 'apartment':
      return { ...base, sizeScale: 0.95, circulationAllowance: 0.07, passageWeight: 0.02, hubBedroomPenalty: 1.2 };
    case 'rental': // self-contained floors, stair reachable from outside, efficient
      return { ...base, sizeScale: 0.93, circulationAllowance: 0.08, passageWeight: 0.02, hubBedroomPenalty: 1.2, separateUpperEntrance: true, stairNearEntrance: 2 };
    default:
      return base;
  }
}

export function classifyBuilding(houseType: string): BuildingCategory {
  const lt = (houseType || '').toLowerCase();
  if (lt.includes('1 bhk') || lt.includes('2 bhk')) return 'compact';
  if (lt.includes('duplex')) return 'duplex';
  if (lt.includes('courtyard')) return 'courtyard';
  if (lt.includes('kerala')) return 'kerala';
  if (lt.includes('farm')) return 'farmhouse';
  if (lt.includes('luxury')) return 'luxury';
  if (lt.includes('villa')) return 'villa';
  if (lt.includes('contemporary')) return 'contemporary';
  if (lt.includes('modern')) return 'modern';
  if (lt.includes('traditional')) return 'traditional';
  if (lt.includes('compact')) return 'compact';
  if (lt.includes('rental') || lt.includes('investment')) return 'rental';
  if (lt.includes('apartment') || lt.includes('flat')) return 'apartment';
  return 'independent';
}

// ---------------------------------------------------------------------------
// Adjacency (soft, symmetric lookups) — positive = want shared wall.
// ---------------------------------------------------------------------------
const ADJ: Record<string, Record<string, number>> = {
  living:  { dining: 3, kitchen: 0.8, staircase: 1.2, pooja: 0.8, parking: 1, guest: 0.8, balcony: 0.8, family: 0.5, bathroom: -1.5, bedroom: -0.2 },
  dining:  { kitchen: 3.5, living: 3, balcony: 0.5, bedroom: -0.5, bathroom: -0.6, parking: -1 },
  kitchen: { store: 1.5, utility: 2, dining: 3.5, bedroom: -2, bathroom: -3, guest: -1.5, parking: -1.5, living: 0.6 },
  bedroom: { bathroom: 3, balcony: 1.2, bedroom: 0.3, study: 0.4, kitchen: -2, dining: -0.5, parking: -2, store: -0.2 },
  bathroom:{ bedroom: 2.5, guest: 1.2, corridor: 1, staircase: 0.3, kitchen: -3, dining: -0.6, living: -1.5, parking: -2 },
  guest:   { bathroom: 1.2, living: 0.8, kitchen: -1.5 },
  store:   { kitchen: 1.5, utility: 1, bedroom: -0.2 },
  utility: { kitchen: 2, store: 1, bedroom: -1, living: -0.6 },
  pooja:   { living: 1, dining: 0.5, bathroom: -3, kitchen: -1 },
  study:   { bedroom: 0.6, bathroom: -0.5 },
  family:  { balcony: 1, staircase: 0.8, kitchen: 0.3 },
  parking: { living: 1, store: 0.3, kitchen: -1.5, bedroom: -2 },
  staircase: { corridor: 1, living: 1.2, family: 0.8 },
  balcony: {},
  corridor: {},
};
export function adjacencyWeight(a: string, b: string): number {
  return ADJ[a]?.[b] ?? ADJ[b]?.[a] ?? 0;
}

// ---------------------------------------------------------------------------
// Doors: which pairs may be joined by a door, and what it costs (privacy etc.)
// ---------------------------------------------------------------------------
export const HUBS = new Set(['corridor', 'living', 'dining', 'family']);

/** Door-cost between owner `child` and parent `parent` (parent = side you come from). null = forbidden. */
export function doorCost(parent: string, child: string, strat: Strategy, parentFloor0 = true): number | null {
  const pHub = HUBS.has(parent) || (parent === 'staircase' && !parentFloor0);
  if (child === 'bedroom') {
    if (parent === 'corridor' || parent === 'staircase' || parent === 'family') return parent === 'family' ? 0.8 : 0;
    if (parent === 'living' || parent === 'dining') return strat.hubBedroomPenalty;
    return null;
  }
  if (child === 'bathroom') {
    if (parent === 'corridor' || parent === 'staircase') return 0;
    if (parent === 'bedroom') return 0.3;
    if (parent === 'guest') return 0.2;
    if (parent === 'family') return 1.5;
    if (parent === 'living') return 3.5; // tolerated only when nothing better is adjacent
    if (parent === 'dining') return 2.2;
    return null;
  }
  if (child === 'kitchen') {
    if (parent === 'dining') return 0;
    if (parent === 'living') return 1.2;
    if (parent === 'corridor' || parent === 'family') return 1;
    return null;
  }
  if (child === 'utility' || child === 'store') {
    if (parent === 'kitchen') return 0;
    if (pHub) return 0.6;
    if (child === 'store' && parent === 'utility') return 0.3;
    return null;
  }
  if (child === 'parking') {
    if (parent === 'living' || parent === 'corridor') return 0.5;
    return null;
  }
  if (child === 'balcony') {
    if (parent === 'bedroom' || parent === 'living' || parent === 'family' || parent === 'dining') return 0;
    return null;
  }
  if (child === 'guest' || child === 'study' || child === 'pooja') {
    return pHub ? 0 : null;
  }
  if (child === 'staircase') return pHub ? 0 : null;
  if (child === 'living' || child === 'dining' || child === 'family' || child === 'corridor') {
    if (pHub) return 0.2;
    if (parent === 'staircase' && !parentFloor0) return 0;
    return null;
  }
  return pHub ? 0.5 : null;
}

export const DOOR_WIDTH: Record<string, number> = {
  bathroom: 2.5, store: 2.5, utility: 2.5, pooja: 2.5, bedroom: 3, kitchen: 3, living: 3.5, dining: 3.5,
  family: 3.5, guest: 3, study: 3, balcony: 3, parking: 3, staircase: 3, corridor: 3,
};
export function doorWidthFor(a: string, b: string): number {
  if (a === 'bathroom' || b === 'bathroom') return 2.5;
  return Math.min(DOOR_WIDTH[a] ?? 3, DOOR_WIDTH[b] ?? 3) >= 3 ? 3 : 2.5;
}

// Vastu preferences (compass octants; N is up in the PLOT frame)
export const VASTU: Record<string, string[]> = {
  kitchen: ['SE', 'E', 'NW'], pooja: ['NE', 'N', 'E'], bedroom: ['SW', 'S', 'W'], master: ['SW', 'S'],
  bathroom: ['NW', 'W'], living: ['NE', 'N', 'E'], study: ['NE', 'W', 'N'], store: ['NW', 'SW', 'W'],
  staircase: ['S', 'W', 'SW'], dining: ['W', 'E', 'S'], utility: ['SE', 'NW'],
};
