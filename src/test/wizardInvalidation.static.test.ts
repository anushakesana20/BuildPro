// Static guarantees behind "changing the plot invalidates the plan and the dependent pages can regenerate with the latest inputs".
// The behavioural version is flow.test.tsx (needs real vitest + jsdom + React). These checks run without a browser.
import { describe, it, expect } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
const read = (f: string) => fs.readFileSync(path.resolve(__dirname, '..', f), 'utf8');

describe('wizard: plot change -> stale plan -> regenerate', () => {
  const ctx = read('context/ProjectContext.tsx'); const req = read('components/PlanRequired.tsx'); const app = read('App.tsx');
  it('a plot change (other than the display unit) invalidates the plan, and invalidation also cancels any generation in flight', () => {
    const setPlotFn = ctx.slice(ctx.indexOf('const setPlot = '), ctx.indexOf('const setRequirements'));
    expect(setPlotFn).toContain('if (!onlyUnit) invalidatePlans()'); expect(setPlotFn).toContain('if (same(p, plot)) return');
    const inv = ctx.slice(ctx.indexOf('const invalidatePlans'), ctx.indexOf('const setPlot'));
    for (const t of ['genCounter.current++', 'generationHandle.current?.cancel()', 'setFloorPlans([])', 'setIsGenerating(false)', 'setGenerationFailed(false)']) expect(inv).toContain(t);
  });
  it('plansUpToDate compares the stored signature with the CURRENT plot, requirements and house type', () => {
    expect(ctx).toMatch(/const currentSig = planSignature\(plot, requirements, houseType\)/); expect(ctx).toMatch(/plansUpToDate = floorPlans\.length > 0 && floorPlans\.length === plot\.floors && floorPlans\.every\(p => p\.inputSignature === currentSig\)/);
  });
  it('floor plan, 3D and cost pages all refuse to show a stale plan and offer the Generate button', () => {
    expect(read('pages/FloorPlanView.tsx')).toMatch(/!plansUpToDate\) return <PlanRequired/); expect(read('pages/Visualization3D.tsx')).toMatch(/if \(!plansUpToDate\) return <PlanRequired/); expect(read('pages/CostEstimator.tsx')).toMatch(/if \(!plansUpToDate\) return <PlanRequired/);
    expect(req).toContain('Generate Floor Plan'); expect(req).toMatch(/onClick=\{\(\) => \{ void generatePlans\(\); \}\}/);          // no arguments: uses the context's CURRENT plot
    expect(ctx).toMatch(/const effPlot = params\?\.plot \?\? plot;/);
  });
  it('the wizard prefetches its lazy pages so a step never waits on a cold download behind a blank "Loading..." screen', () => {
    expect(app).toMatch(/export function prefetchPlanPages\(\)/); for (const l of ['loadFloorPlanView', 'loadVisualization3D', 'loadCostEstimator']) { expect(app).toContain(`const ${l} = () => import(`); expect(app).toContain(`lazy(${l})`); }
    expect(app).toMatch(/useEffect\(\(\) => \{ if \(inWizard\) prefetchPlanPages\(\); \}, \[inWizard\]\)/);
  });
});
