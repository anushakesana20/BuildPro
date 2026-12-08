import type { PlotDetails, ProjectRequirements } from '@/types';

/** Bump when the generator changes in a way that makes older saved plans untrustworthy. */
export const ENGINE_VERSION = 2;

/**
 * Deterministic signature of everything the generated plan depends on. A saved or
 * in-memory plan is only trusted when its stored signature equals the signature of the
 * current inputs; otherwise it is stale and must be regenerated.
 */
export function planSignature(plot: PlotDetails, requirements: ProjectRequirements, houseType: string): string {
  const n = (v: number) => Math.round(v * 1000) / 1000;
  return JSON.stringify({
    e: ENGINE_VERSION,
    L: n(plot.length_ft), W: n(plot.width_ft), F: plot.floors,
    road: plot.roadDirection, facing: plot.plotFacing,
    sb: [plot.frontSetback, plot.rearSetback, plot.leftSetback, plot.rightSetback].map(n),
    type: houseType,
    bed: requirements.bedrooms, bath: requirements.bathrooms, vastu: !!requirements.vastu,
    rooms: requirements.rooms.filter(r => r.selected).map(r => r.type).sort(),
  });
}
