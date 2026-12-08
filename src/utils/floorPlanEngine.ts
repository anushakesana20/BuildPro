/**
 * Public API of the floor-plan engine (kept at its original import path).
 *
 * The old row-packing generator was replaced by the constraint-based solver in
 * ./floorplan (see solver.ts for the model and search). One generated plan —
 * rooms in PLOT coordinates plus the walls/doors/windows/furniture derived from
 * those rooms — drives the 2D canvas, the 3D viewer and the quantity take-off.
 */
import type { FloorPlanData, PlotDetails, ProjectRequirements } from '@/types';
import { generateBuildingPlans, PRELIMINARY_NOTICE, type GenerationWarning } from './floorplan/generate';
import { validateFloorPlan, validateBuilding, type ValidationResult } from './floorplan/validate';
import { buildableAreaOf } from './floorplan/frame';

export type { GenerationWarning, ValidationResult };
export { generateBuildingPlans, validateFloorPlan, validateBuilding, PRELIMINARY_NOTICE };

interface GenerateParams {
  plot: PlotDetails;
  requirements: ProjectRequirements;
  houseType: string;
  floorNumber: number;
  totalFloors: number;
}

export interface GenerationResult {
  data: FloorPlanData | null;
  warnings: GenerationWarning[];
  validation: ValidationResult;
}

/** Compatibility wrapper: generates the whole building and returns one floor. */
export function generateFloorPlanWithWarnings(params: GenerateParams): GenerationResult {
  const r = generateBuildingPlans({ plot: params.plot, requirements: params.requirements, houseType: params.houseType, totalFloors: params.totalFloors });
  return { data: r.plans ? r.plans[params.floorNumber] ?? null : null, warnings: r.warnings, validation: r.validation };
}

export function generateFloorPlan(params: GenerateParams): FloorPlanData {
  const r = generateFloorPlanWithWarnings(params);
  return r.data ?? {
    rooms: [], doors: [], windows: [], furniture: [], plotLength: params.plot.length_ft, plotWidth: params.plot.width_ft,
    buildableX: 0, buildableY: 0, buildableWidth: 0, buildableHeight: 0, northAngle: 0,
  };
}

/** Buildable area in sq ft (zero setbacks are respected). */
export function calculateBuildableArea(plot: PlotDetails): number {
  return Math.max(0, buildableAreaOf(plot));
}

/** Rough estimate used only before a plan exists; once plans exist the real gross area is used. */
export function calculateBuiltUpArea(plot: PlotDetails, floors: number): number {
  return Math.round(calculateBuildableArea(plot) * 0.85 * floors);
}
