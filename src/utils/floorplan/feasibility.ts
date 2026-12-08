/**
 * Feasibility analysis: explains WHY a request cannot be built using real numbers, and classifies it:
 *   'impossible'  - the rooms cannot fit even at their minimum sizes (user must change the requirement)
 *   'tight'       - fits by area only if everything is near minimum; the arrangement search found nothing
 *   'plausible'   - area is not the limiting factor (a solver/arrangement problem, reported as such)
 */
import type { FloorProgram } from './solver';
import type { GenerationWarning } from './generate';

export type Feasibility = 'impossible' | 'tight' | 'plausible';

export interface FeasibilityReport {
  verdict: Feasibility;
  usableArea: number;
  perFloor: { floor: number; minNeeded: number; idealNeeded: number; rooms: string[] }[];
  lines: string[];
  suggestions: string[];
}

const WALL_ALLOWANCE = 1.06;   // interior walls + door clearance on top of the sum of room areas
const CIRC_MIN = 1.04;         // unavoidable circulation in addition to the stair

export function analyzeFeasibility(programs: FloorProgram[], buildableW: number, buildableH: number, wallMargin = 0.75): FeasibilityReport {
  const usableW = Math.max(0, buildableW - wallMargin), usableH = Math.max(0, buildableH - wallMargin);
  const usable = usableW * usableH;
  const lines: string[] = [];
  const suggestions: string[] = [];
  const perFloor = programs.map(p => {
    const min = p.items.reduce((a, i) => a + i.std.minArea, 0) * WALL_ALLOWANCE * CIRC_MIN;
    const ideal = p.items.reduce((a, i) => a + i.std.idealArea, 0) * WALL_ALLOWANCE * CIRC_MIN;
    return { floor: p.floorIndex, minNeeded: Math.round(min), idealNeeded: Math.round(ideal), rooms: p.items.map(i => i.name) };
  });

  // The footprint is shared by all floors, so the biggest floor decides.
  const worst = perFloor.reduce((a, b) => (b.minNeeded > a.minNeeded ? b : a), perFloor[0]);
  const wp = programs[worst.floor];
  const biggest = [...wp.items].filter(i => i.type !== 'staircase').sort((a, b) => b.std.minArea - a.std.minArea).slice(0, 3);

  // dimension checks: a room can never be wider/deeper than the buildable area
  const dimIssues: string[] = [];
  for (const p of programs) for (const i of p.items) {
    const need = i.type === 'parking' ? 16 : i.std.minDim;
    if (need > Math.max(usableW, usableH) + 1e-6) dimIssues.push(`${i.name} needs at least ${need} ft in one direction but the buildable area is only ${usableW.toFixed(0)} × ${usableH.toFixed(0)} ft`);
  }
  if (dimIssues.length) {
    lines.push(`Dimension conflict: ${[...new Set(dimIssues)].slice(0, 2).join('; ')}.`);
    suggestions.push('Reduce setbacks (only where legally permitted) or choose a larger plot so the room fits in at least one direction.');
  }

  let verdict: Feasibility = 'plausible';
  if (dimIssues.length || worst.minNeeded > usable) verdict = 'impossible';
  else if (worst.minNeeded > usable * 0.78 || worst.idealNeeded > usable * 1.25) verdict = 'tight';

  const fl = `floor ${worst.floor + 1}`;
  if (worst.minNeeded > usable) {
    lines.unshift(`Not enough area: ${fl} needs about ${worst.minNeeded} sq ft even with every room at its minimum size (rooms ${Math.round(wp.items.reduce((a, i) => a + i.std.minArea, 0))} sq ft + walls/circulation), but the usable buildable area is ${Math.round(usable)} sq ft (${usableW.toFixed(0)} × ${usableH.toFixed(0)} ft after setbacks and walls).`);
  } else if (verdict === 'tight') {
    lines.unshift(`Very tight: ${fl} needs about ${worst.minNeeded} sq ft at minimum room sizes (about ${worst.idealNeeded} sq ft at comfortable sizes) inside ${Math.round(usable)} sq ft of usable buildable area, and no arrangement keeps every room at or above its minimum dimensions.`);
  } else {
    lines.unshift(`The rooms need about ${worst.minNeeded}–${worst.idealNeeded} sq ft on ${fl} and ${Math.round(usable)} sq ft is available, but no arrangement of these rooms met every rule (minimum dimensions, doors to every room, windows on exterior walls, the shared staircase).`);
  }
  if (biggest.length && verdict !== 'plausible') lines.push(`Largest rooms on ${fl}: ${biggest.map(b => `${b.name} (min ${b.std.minArea} sq ft)`).join(', ')}.`);

  // concrete, quantified suggestions
  const dropCandidates = wp.items.filter(i => !['staircase', 'bedroom', 'bathroom', 'kitchen', 'living'].includes(i.type)).sort((a, b) => b.std.minArea - a.std.minArea);
  const overBy = worst.minNeeded - usable * 0.9;
  if (dropCandidates.length) {
    const pick: string[] = []; let freed = 0;
    for (const d of dropCandidates) { pick.push(d.name); freed += d.std.minArea * WALL_ALLOWANCE; if (overBy <= 0 || freed >= overBy) break; }
    suggestions.push(`Deselect ${pick.join(' and ')} (frees about ${Math.round(freed)} sq ft on ${fl}).`);
  }
  if (programs.length < 3 && wp.items.some(i => i.type === 'bedroom' || i.type === 'study' || i.type === 'balcony' || i.type === 'guest')) {
    suggestions.push(`Add a floor: rooms can be spread over ${programs.length + 1} floors so each floor needs less area.`);
  }
  const bedCount = programs.reduce((a, p) => a + p.items.filter(i => i.type === 'bedroom').length, 0);
  if (bedCount > 1 && verdict !== 'plausible') suggestions.push(`Reduce bedrooms from ${bedCount} to ${bedCount - 1} (each bedroom needs at least ${wp.items.find(i => i.type === 'bedroom')?.std.minArea ?? 100} sq ft plus wall and circulation share).`);
  const targetArea = Math.round(worst.minNeeded / 0.7);
  if (verdict !== 'plausible') suggestions.push(`Alternatively use a plot whose buildable area is at least ${targetArea} sq ft (about ${Math.round(Math.sqrt(targetArea * 0.75))} × ${Math.round(Math.sqrt(targetArea / 0.75))} ft after setbacks).`);
  return { verdict, usableArea: Math.round(usable), perFloor, lines, suggestions };
}

export function toWarning(r: FeasibilityReport, solverLines: string[]): GenerationWarning {
  return { message: [...r.lines, ...solverLines].join(' '), suggestions: r.suggestions.length ? r.suggestions : ['Choose a different building type or adjust the room selection.'] };
}

/**
 * Feasibility across EVERY room-to-floor split the generator can try. A request is only called 'impossible' when no split can
 * bring the busiest floor under the usable area at minimum room sizes; otherwise it stays 'tight'/'plausible' (not proven).
 * Returns the analysis of the most favourable split, so the message quotes the best case, not an arbitrary one.
 */
export function analyzeBestSplit(programSets: FloorProgram[][], buildableW: number, buildableH: number): FeasibilityReport {
  let best: FeasibilityReport | null = null;
  let bestWorst = Infinity;
  for (const programs of programSets) {
    const rep = analyzeFeasibility(programs, buildableW, buildableH);
    const worst = Math.max(...rep.perFloor.map(f => f.minNeeded));
    if (worst < bestWorst) { bestWorst = worst; best = rep; }
  }
  return best as FeasibilityReport;
}
