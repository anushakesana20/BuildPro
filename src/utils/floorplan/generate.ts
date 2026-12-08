import type { FloorPlanData, PlotDetails, ProjectRequirements, Room, PlanMetrics } from '@/types';
import { buildPlotFrame, type PlotFrame } from './frame';
import { stdFor, classifyBuilding, strategyFor } from './catalog';
import { buildPrograms, emptyFloors, distributionVariants } from './program';
import { analyzeBestSplit, toWarning, type FeasibilityReport } from './feasibility';
import { solveBuilding, setSearchEffort, type SolveResult } from './solver';
import { deriveGeometry } from './openings';
import { validateBuilding, type ValidationResult } from './validate';

export interface GenerationWarning { message: string; suggestions: string[] }

/** Optional controls. All fields are optional so existing callers behave exactly as before. */
export interface GenerateOptions {
  /** Called at coarse stages (never inside the hot search loop). Safe to post from a Web Worker. */
  onProgress?: (p: { stage: 'checking' | 'fast-search' | 'alternative-layouts' | 'deep-search' | 'validating'; detail?: string; step?: number; steps?: number }) => void;
  /**
   * Largest usable area (sq ft) for which the deep pass is attempted. Default keeps the main-thread limit (2600). A caller that
   * runs the engine off the main thread (the Web Worker) passes Infinity.
   */
  deepSearchMaxArea?: number;
}

export interface BuildingParams {
  plot: PlotDetails;
  requirements: ProjectRequirements;
  houseType: string;
  totalFloors: number;
}

export interface BuildingResult {
  plans: FloorPlanData[] | null;
  warnings: GenerationWarning[];
  validation: ValidationResult;
}

export const PRELIMINARY_NOTICE =
  'Preliminary concept plan only — not construction-ready and not code-approved. Have it reviewed by a qualified architect/engineer before use.';

const REASON_TEXT: [RegExp, string][] = [
  [/exterior wall/i, 'not every habitable room can touch an exterior wall for light and ventilation'],
  [/cannot be reached|no permitted door|No bathroom is reachable|No room can host|fewer than two rooms/i, 'no arrangement lets every room be reached through permitted doors (bedrooms may not be walk-through, a common bathroom must be reachable without crossing a bedroom)'],
  [/parking/i, 'parking needs at least 9.5 ft of road frontage and 16 ft of depth'],
  [/filled|thickness|rounding/i, 'the room sizes cannot be balanced within the available width and depth without breaking a minimum or maximum size'],
  [/upper floor/i, 'an upper floor cannot be arranged around the shared staircase'],
];

function explainFailure(res: SolveResult, frame: PlotFrame, floors: number, feas: FeasibilityReport): GenerationWarning {
  const solverLines: string[] = [];
  if (res.impossible) solverLines.push(res.impossible);
  else {
    const top = [...res.stats.reasons.entries()].sort((a, b) => b[1] - a[1]);
    const seen = new Set<string>();
    for (const [k] of top) {
      const hit = REASON_TEXT.find(([re]) => re.test(k));
      if (hit && !seen.has(hit[1])) { seen.add(hit[1]); solverLines.push(`Main blocker found while arranging rooms: ${hit[1]}.`); }
      if (seen.size >= 2) break;
    }
    solverLines.push(`${res.stats.evaluated} candidate layouts were evaluated.`);
  }
  void floors; void frame;
  return toWarning(feas, solverLines);
}

/** The deep pass runs synchronously (it can take tens of seconds), so it is skipped on very large plots to avoid freezing the browser. */
export const DEEP_SEARCH_MAX_AREA = 2600;

export function generateBuildingPlans(params: BuildingParams, options: GenerateOptions = {}): BuildingResult {
  const { plot, requirements, houseType } = params;
  const progress = options.onProgress ?? (() => undefined);
  const deepMax = options.deepSearchMaxArea ?? DEEP_SEARCH_MAX_AREA;
  progress({ stage: 'checking' });
  const total = Math.max(1, Math.round(params.totalFloors));
  const fail = (message: string, suggestions: string[], errors: string[]): BuildingResult => ({
    plans: null, warnings: [{ message, suggestions }], validation: { valid: false, errors, warnings: [] },
  });

  if (!(plot.length_ft > 0) || !(plot.width_ft > 0)) return fail('Plot dimensions must be positive.', ['Enter the plot length and width.'], ['Invalid plot.']);
  const frame = buildPlotFrame(plot);
  if (frame.buildable.width <= 0 || frame.buildable.height <= 0) {
    return fail(`The setbacks leave no buildable area on a ${plot.length_ft} × ${plot.width_ft} ft plot.`, ['Reduce the setbacks (only where legally permitted).'], ['No buildable area.']);
  }

  const cat = classifyBuilding(houseType);
  const strat = strategyFor(cat);
  const programs = buildPrograms(requirements, total, cat, strat, frame.buildable.width * frame.buildable.height);
  if (!programs[0].items.length) return fail('No rooms were selected.', ['Select at least one room.'], ['No rooms specified.']);
  const empty = emptyFloors(programs);
  if (empty.length) {
    const usable = programs.flatMap(p => p.items).filter(i => i.type !== 'staircase' && i.type !== 'bathroom').length;
    return fail(
      `${total} floors were requested but the selection contains only ${usable} room${usable === 1 ? '' : 's'} besides bathrooms and the staircase, so floor${empty.length > 1 ? 's' : ''} ${empty.map(f => f + 1).join(', ')} would hold nothing usable. Rooms are never duplicated or invented to fill a floor.`,
      [`Reduce the number of floors to ${Math.max(1, usable)} or fewer.`, 'Add bedrooms or select more rooms (study, family room, balcony and guest room suit upper floors).'],
      ['Empty floor.'],
    );
  }

  let useStrat = strat;
  let courtyardNote: string | null = null;
  const capacity = frame.buildable.width * frame.buildable.height;
  const variants = distributionVariants(requirements, total, cat, strat.sizeScale, capacity);
  const bestSplitFeasibility = () => analyzeBestSplit([programs, ...variants.map(v => buildPrograms(requirements, total, cat, strat, capacity, v))].filter(ps => emptyFloors(ps).length === 0), frame.buildable.width, frame.buildable.height);
  progress({ stage: 'fast-search' });
  let res = solveBuilding({ frame, strat: useStrat, vastu: !!requirements.vastu, programs });
  let usedPrograms = programs;
  const tryVariants = (st: typeof strat) => {
    // multi-storey: if the default room split cannot be arranged, try the other sensible splits (rooms only move)
    for (let v = 1; v < variants.length && !res.solution; v++) {
      progress({ stage: 'alternative-layouts', step: v, steps: variants.length - 1, detail: 'Trying a different room-to-floor split' });
      const progs = buildPrograms(requirements, total, cat, st, capacity, variants[v]);
      if (emptyFloors(progs).length) continue;
      const r2 = solveBuilding({ frame, strat: st, vastu: !!requirements.vastu, programs: progs });
      if (r2.solution) { res = r2; usedPrograms = progs; }
    }
  };
  if (!res.solution) tryVariants(useStrat);
  if (!res.solution && strat.courtyard) {
    // A central courtyard costs ~8-12 ft of depth. If the plot cannot afford it, fall back to the
    // closest non-courtyard strategy and say so — never silently drop it, never override the user's rooms.
    useStrat = { ...strat, courtyard: undefined, passageWeight: 0.012, circulationAllowance: 0.1 };
    res = solveBuilding({ frame, strat: useStrat, vastu: !!requirements.vastu, programs });
    if (!res.solution) tryVariants(useStrat);
    courtyardNote = 'A central courtyard does not fit with these rooms on this plot, so the plan was generated without it. Reduce rooms/bedrooms, add a floor, or enlarge the buildable area to get a courtyard.';
  }
  if (!res.solution && !strat.courtyard) {
    // Deep pass: only for requests the fast pass could not place and that are not impossible by area.
    const quick = bestSplitFeasibility();
    if (quick.verdict !== 'impossible' && quick.usableArea <= deepMax) {
      progress({ stage: 'deep-search', detail: 'Extended search for a harder layout' });
      setSearchEffort(true);
      try {
        res = solveBuilding({ frame, strat: useStrat, vastu: !!requirements.vastu, programs });
        if (!res.solution) tryVariants(useStrat);
      } finally { setSearchEffort(false); }
    }
  }
  if (!res.solution) {
    const feas = bestSplitFeasibility();
    const w = explainFailure(res, frame, total, feas);
    if (feas.verdict !== 'impossible' && feas.usableArea > deepMax) {
      w.message += ' The extended search was not run because this plot is very large and the search would freeze the browser; reducing the number of selected rooms by one or two usually lets a plan be found.';
    }
    return { plans: null, warnings: [w], validation: { valid: false, errors: ['Could not place all rooms.'], warnings: [] } };
  }
  void usedPrograms;

  const warnings: GenerationWarning[] = courtyardNote ? [{ message: courtyardNote, suggestions: ['Reduce the number of rooms, add a floor, or enlarge the buildable area.'] }] : [];
  const plans: FloorPlanData[] = [];
  const b = frame.buildable;

  res.solution.floors.forEach((sf, f) => {
    const rooms: Room[] = sf.rooms.map(r => {
      const p = frame.solverToPlot({ x: r.x, y: r.y, w: r.w, h: r.h });
      const master = /master/i.test(r.name);
      const std = stdFor(r.type, master);
      const court = !!useStrat.courtyard && f === 0 && r.type === 'corridor';
      return {
        id: r.id, name: court ? 'Courtyard' : r.name, type: r.type, floor: f,
        x: p.x, y: p.y, width: p.w, height: p.h, color: court ? stdFor('courtyard').color : std.color, zone: std.zone,
        ...(court ? { openToSky: true } : {}),
      };
    });
    const fpP = frame.solverToPlot({ x: sf.footprint.x, y: sf.footprint.y, w: sf.footprint.w, h: sf.footprint.h });
    const fp = { x: fpP.x, y: fpP.y, w: fpP.w, h: fpP.h };
    const g = deriveGeometry(rooms, fp, frame.frontWall, f, useStrat);
    const stair = rooms.find(r => r.type === 'staircase');
    const live = rooms.filter(r => r.type !== 'corridor');
    const openArea = rooms.filter(r => r.openToSky).reduce((a, r) => a + r.width * r.height, 0);
    const liveArea = live.reduce((s, r) => s + r.width * r.height, 0);
    const circ = rooms.filter(r => r.type === 'corridor' && !r.openToSky).reduce((s, r) => s + r.width * r.height, 0);
    const len = (k: string) => g.walls.filter(w => w.kind === k).reduce((s, w) => s + Math.abs(w.x2 - w.x1) + Math.abs(w.y2 - w.y1), 0);
    const metrics: PlanMetrics = {
      grossArea: liveArea + circ, openToSkyArea: openArea, footprintArea: fp.w * fp.h, roomAreaExCirculation: liveArea, circulationArea: circ,
      exteriorWallLength: len('exterior'), interiorWallLength: len('interior'),
      efficiency: (liveArea + circ) > 0 ? liveArea / (fp.w * fp.h) : 0,
      coverageOfBuildable: (fp.w * fp.h) / Math.max(1, b.width * b.height), score: sf.score,
    };
    plans.push({
      version: 2, floor: f, rooms, doors: g.doors, windows: g.windows, furniture: g.furniture, walls: g.walls,
      plotLength: plot.length_ft, plotWidth: plot.width_ft,
      buildableX: b.x, buildableY: b.y, buildableWidth: b.width, buildableHeight: b.height,
      northAngle: 0, roadDirection: plot.roadDirection, frontWall: frame.frontWall,
      footprint: { x: fp.x, y: fp.y, width: fp.w, height: fp.h },
      stairRect: stair ? { x: stair.x, y: stair.y, width: stair.width, height: stair.height } : undefined,
      metrics, notes: g.notes, floorCount: res.solution!.floors.length,
    });
  });

  const validation = validateBuilding(plans, requirements, houseType);
  if (!validation.valid) {
    return {
      plans: null,
      warnings: [{ message: 'The generated plan failed its own validation: ' + validation.errors.slice(0, 4).join(' '), suggestions: ['Adjust the requirements slightly and try again.'] }],
      validation,
    };
  }

  // user-facing warnings (never silent)
  plans.forEach((p, f) => {
    const tag = plans.length > 1 ? `Floor ${f + 1}: ` : '';
    const tight = p.rooms.filter(r => r.type !== 'corridor' && r.width * r.height < stdFor(r.type, /master/i.test(r.name)).minArea * 1.1);
    if (tight.length) warnings.push({ message: `${tag}${tight.map(r => r.name).join(', ')} ${tight.length > 1 ? 'are' : 'is'} close to the minimum comfortable size.`, suggestions: ['A larger plot or fewer rooms would give more generous rooms.'] });
    (p.notes ?? []).forEach(n => warnings.push({ message: `${tag}${n}`, suggestions: ['Furniture is illustrative; the room itself is still valid.'] }));
  });
  warnings.push({ message: PRELIMINARY_NOTICE, suggestions: [] });
  return { plans, warnings, validation };
}
