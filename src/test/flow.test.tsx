// @vitest-environment jsdom
import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, fireEvent, waitFor, cleanup } from '@testing-library/react';
import { MemoryRouter, useNavigate } from 'react-router-dom';
import type { ReactNode } from 'react';

vi.mock('@/lib/supabase', async () => {
  const m = await import('@/test/fakeSupabase');
  return { supabase: m.fakeSupabase };
});
// The WebGL viewer cannot run in jsdom; the plan data it consumes is covered by engine tests.
vi.mock('@/components/Viewer3D', () => ({ default: () => null }));

import { AuthProvider } from '@/context/AuthContext';
import { ProjectProvider } from '@/context/ProjectContext';
import { AppRoutes } from '@/App';
import { fake } from '@/test/fakeSupabase';

// jsdom lacks ResizeObserver (used by the charting library on the cost page)
globalThis.ResizeObserver = globalThis.ResizeObserver ?? class { observe() {} unobserve() {} disconnect() {} };

let go: (to: string) => void = () => {};
function NavProbe() { const n = useNavigate(); go = (to: string) => n(to); return null; }

function App({ start }: { start: string }): ReactNode {
  return (
    <AuthProvider>
      <ProjectProvider>
        <MemoryRouter initialEntries={[start]}>
          <NavProbe />
          <AppRoutes />
        </MemoryRouter>
      </ProjectProvider>
    </AuthProvider>
  );
}

const svgText = (c: HTMLElement) => Array.from(c.querySelectorAll('svg text')).map(t => t.textContent ?? '').join('|');
const num = (label: string) => screen.getByLabelText(label) as HTMLInputElement;
const setNum = (label: string, v: string) => fireEvent.change(num(label), { target: { value: v } });

async function fillPlotAndPickType(opts: { L: string; W: string; floors: string; type: string }) {
  await screen.findByLabelText('Plot length');
  setNum('Plot length', opts.L); setNum('Plot width', opts.W); setNum('Number of floors', opts.floors);
  fireEvent.click(screen.getByRole('button', { name: /continue to house type/i }));
  fireEvent.click(await screen.findByRole('button', { name: new RegExp(opts.type, 'i') }));
  await screen.findByRole('button', { name: /generate floor plan/i });
}
const toggleRoom = (label: string) => fireEvent.click(screen.getByRole('button', { name: new RegExp(`^${label}`) }));
async function generate() {
  fireEvent.click(screen.getByRole('button', { name: /generate floor plan/i }));
  await screen.findByTestId('room-summary', undefined, { timeout: 60000 });
}
const summaryText = () => screen.getByTestId('room-summary').textContent ?? '';

beforeEach(() => {
  localStorage.clear();
  fake.db.tables = { projects: [], floor_plans: [], cost_estimates: [], labour: [] };
  fake.db.failures.clear();
  fake.db.calls.length = 0;
});
afterEach(() => cleanup());

describe('wizard: plot -> house type -> requirements -> plan (Test A inputs)', () => {
  it('passes the real form values to the engine and shows exact room counts', async () => {
    const { container } = render(<App start="/plan/plot" />);
    await fillPlotAndPickType({ L: '30', W: '50', floors: '1', type: 'Compact House' });
    // house type suggested its bedroom default; the user then sets exact values
    fireEvent.click(screen.getByRole('button', { name: '2 bedrooms' }));
    fireEvent.click(screen.getByRole('button', { name: '1 bathroom' }));
    toggleRoom('Dining Room'); toggleRoom('Parking');          // leaves only Living + Kitchen
    await generate();
    expect(summaryText()).toMatch(/Bedrooms\s*2 \/ 2/);
    expect(summaryText()).toMatch(/Bathrooms\s*1 \/ 1/);
    expect(summaryText()).toMatch(/Kitchen\s*1 \/ 1/);
    expect(summaryText()).toMatch(/Living Room\s*1 \/ 1/);
    expect(summaryText()).not.toMatch(/Pooja|Dining|Parking|Study|Store/);
    const t = svgText(container);
    expect(t).toContain('Master Bedroom'); expect(t).toContain('Kitchen'); expect(t).toContain('Living Room');
    expect(t).not.toMatch(/Pooja|Dining|Parking|Store|Study/);
    expect(t).toContain("30'");        // plot dimension labels use the entered values
    expect(t).toContain("50'");
  }, 120000);

  it('Back and Next keep the house type and the selected rooms', async () => {
    render(<App start="/plan/plot" />);
    await fillPlotAndPickType({ L: '30', W: '50', floors: '1', type: 'Compact House' });
    fireEvent.click(screen.getByRole('button', { name: '2 bedrooms' }));
    toggleRoom('Pooja Room');                                   // add pooja
    fireEvent.click(screen.getByRole('button', { name: /back/i }));
    await screen.findByText('Compact House');
    fireEvent.click(screen.getByRole('button', { name: /compact house/i }));
    await screen.findByRole('button', { name: /generate floor plan/i });
    expect(screen.getByRole('button', { name: '2 bedrooms' }).getAttribute('aria-pressed')).toBe('true');
    expect(screen.getByRole('button', { name: /^Pooja Room/ }).parentElement?.className).toMatch(/amber-50/);   // still selected
  }, 120000);
});

describe('Test B then regenerate with the latest values; Test C duplex with floor tabs', () => {
  it('regenerating after changing selections uses the new values (Test B: modern, 3 bed, 2 bath, pooja)', async () => {
    const { container } = render(<App start="/plan/plot" />);
    await fillPlotAndPickType({ L: '30', W: '50', floors: '1', type: 'Compact House' });
    fireEvent.click(screen.getByRole('button', { name: '2 bedrooms' }));
    fireEvent.click(screen.getByRole('button', { name: '1 bathroom' }));
    toggleRoom('Dining Room'); toggleRoom('Parking');
    await generate();
    const before = svgText(container);
    expect(summaryText()).toMatch(/Bedrooms\s*2 \/ 2/);

    // go back, switch to the Modern type, change counts, add pooja
    go('/plan/house-type');
    fireEvent.click(await screen.findByRole('button', { name: /modern villa/i }));
    await screen.findByRole('button', { name: /generate floor plan/i });
    fireEvent.click(screen.getByRole('button', { name: '3 bedrooms' }));
    fireEvent.click(screen.getByRole('button', { name: '2 bathrooms' }));
    toggleRoom('Pooja Room');
    // earlier toggles (dining/parking) were kept
    expect(screen.getByRole('button', { name: /^Dining Room/ }).parentElement?.className).not.toMatch(/amber-50/);
    await generate();
    expect(summaryText()).toMatch(/Bedrooms\s*3 \/ 3/);
    expect(summaryText()).toMatch(/Bathrooms\s*2 \/ 2/);
    expect(summaryText()).toMatch(/Pooja Room\s*1 \/ 1/);
    const after = svgText(container);
    expect(after).toMatch(/Pooja/);
    expect(after).not.toBe(before);
    // Regenerate button uses the same (latest) inputs and keeps the counts
    fireEvent.click(screen.getByRole('button', { name: /regenerate/i }));
    await screen.findByTestId('room-summary', undefined, { timeout: 60000 });
    expect(summaryText()).toMatch(/Bedrooms\s*3 \/ 3/);
  }, 240000);

  it('Test C: duplex, 2 floors -> two plans, working floor tabs, staircase on both floors', async () => {
    const { container } = render(<App start="/plan/plot" />);
    await fillPlotAndPickType({ L: '30', W: '50', floors: '2', type: 'Duplex' });
    fireEvent.click(screen.getByRole('button', { name: '3 bedrooms' }));
    fireEvent.click(screen.getByRole('button', { name: '3 bathrooms' }));
    toggleRoom('Dining Room'); toggleRoom('Parking');
    await generate();
    expect(summaryText()).toMatch(/Bedrooms\s*3 \/ 3/);
    expect(summaryText()).toMatch(/Bathrooms\s*3 \/ 3/);
    const ground = svgText(container);
    expect(ground).toMatch(/STAIRCASE/);
    fireEvent.click(screen.getByRole('button', { name: 'First Floor' }));
    await waitFor(() => expect(svgText(container)).not.toBe(ground));
    expect(svgText(container)).toMatch(/STAIRCASE/);
    expect(svgText(container)).toContain('Master Bedroom');
    fireEvent.click(screen.getByRole('button', { name: 'Ground Floor' }));
    await waitFor(() => expect(svgText(container)).toBe(ground));
  }, 240000);
});

describe('invalidation and error messages', () => {
  it('changing the plot discards the stale plan and the dependent pages refuse to show estimates', async () => {
    render(<App start="/plan/plot" />);
    await fillPlotAndPickType({ L: '30', W: '50', floors: '1', type: 'Compact House' });
    fireEvent.click(screen.getByRole('button', { name: '2 bedrooms' }));
    fireEvent.click(screen.getByRole('button', { name: '1 bathroom' }));
    await generate();
    go('/plan/cost');
    await screen.findAllByText(/cost/i, undefined, { timeout: 20000 });
    expect(screen.queryByText('No floor plan yet')).toBeNull();

    go('/plan/plot');
    await screen.findByLabelText('Plot width');
    setNum('Plot width', '56');                                 // an input the plan depends on
    go('/plan/floor-plan');
    expect(await screen.findByText('No floor plan yet', undefined, { timeout: 20000 })).toBeTruthy();
    go('/plan/cost');
    expect(await screen.findByText('No floor plan yet', undefined, { timeout: 20000 })).toBeTruthy();
    go('/plan/3d');
    expect(await screen.findByText('No floor plan yet', undefined, { timeout: 20000 })).toBeTruthy();
    // its Generate button runs the real generation with the CURRENT inputs (30 x 56)
    fireEvent.click(await screen.findByRole('button', { name: /generate floor plan/i }, { timeout: 20000 }));
    go('/plan/floor-plan');
    await screen.findByTestId('room-summary', undefined, { timeout: 60000 });
    expect(screen.getAllByText(/30 × 56 ft/).length).toBeGreaterThan(0);
  }, 240000);

  it('unplaceable selections show the real reason on the requirements page, not a fake plan', async () => {
    render(<App start="/plan/plot" />);
    await fillPlotAndPickType({ L: '20', W: '25', floors: '1', type: '4 BHK' });
    fireEvent.click(screen.getByRole('button', { name: '4 bedrooms' }));
    fireEvent.click(screen.getByRole('button', { name: '4 bathrooms' }));
    fireEvent.click(screen.getByRole('button', { name: /generate floor plan/i }));
    const alert = await screen.findByRole('alert', undefined, { timeout: 60000 });
    expect(alert.textContent).toMatch(/sq ft/);
    expect(screen.queryByTestId('room-summary')).toBeNull();
  }, 120000);

  it('rejects an impossible unit of input (metres are converted to feet)', async () => {
    render(<App start="/plan/plot" />);
    await screen.findByLabelText('Plot length');
    fireEvent.click(screen.getByRole('button', { name: 'Metres' }));
    setNum('Plot length', '9.144'); setNum('Plot width', '15.24');
    fireEvent.click(screen.getByRole('button', { name: 'Feet' }));
    await waitFor(() => expect(num('Plot length').value).toBe('30'));
    expect(num('Plot width').value).toBe('50');
  });
});

describe('saving, refreshing and reopening', () => {
  async function planAndSave() {
    const view = render(<App start="/plan/plot" />);
    await fillPlotAndPickType({ L: '30', W: '50', floors: '1', type: 'Compact House' });
    fireEvent.click(screen.getByRole('button', { name: '2 bedrooms' }));
    fireEvent.click(screen.getByRole('button', { name: '1 bathroom' }));
    toggleRoom('Dining Room'); toggleRoom('Parking');
    await generate();
    return view;
  }

  it('saves plot details + requirements + floor plans, and re-saving updates the same project', async () => {
    await planAndSave();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await screen.findByText('Project and floor plans saved.');
    expect(fake.db.tables.projects.length).toBe(1);
    expect(fake.db.tables.floor_plans.length).toBe(1);
    const row = fake.db.tables.projects[0] as { requirements: { plotDetails: { roadDirection: string; frontSetback: number }; bedrooms: number } };
    expect(row.requirements.bedrooms).toBe(2);
    expect(row.requirements.plotDetails.roadDirection).toBe('South');
    expect(row.requirements.plotDetails.frontSetback).toBe(5);
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await waitFor(() => expect(fake.db.calls.filter(c => c === 'projects.upsert').length).toBe(2));
    await screen.findByText('Project and floor plans saved.');
    expect(fake.db.tables.projects.length).toBe(1);           // no duplicate project
    expect(fake.db.tables.floor_plans.length).toBe(1);        // old rows replaced, not accumulated
  }, 240000);

  it('does not claim success when saving fails, and keeps the previous saved plan', async () => {
    await planAndSave();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await screen.findByText('Project and floor plans saved.');
    const savedBefore = JSON.stringify(fake.db.tables.floor_plans);
    fake.db.failures.add('floor_plans.insert');
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    const alert = await screen.findByRole('alert');
    expect(alert.textContent).toMatch(/Could not save the floor plans/);
    expect(screen.queryByText('Project and floor plans saved.')).toBeNull();
    expect(JSON.stringify(fake.db.tables.floor_plans)).toBe(savedBefore);
  }, 240000);

  it('reopening a saved project restores the SAME saved plan (not a regeneration)', async () => {
    await planAndSave();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await screen.findByText('Project and floor plans saved.');
    // mark the stored plan so a regeneration would be detectable
    const rows = fake.db.tables.floor_plans as { layout_data: { rooms: { name: string; type: string }[] } }[];
    rows[0].layout_data.rooms.find(r => r.type === 'kitchen')!.name = 'Edited Kitchen';
    cleanup(); localStorage.clear();                              // a brand-new session

    const { container } = render(<App start="/projects" />);
    fireEvent.click(await screen.findByRole('button', { name: /open/i }));
    await screen.findByTestId('room-summary', undefined, { timeout: 60000 });
    expect(svgText(container)).toContain('Edited Kitchen');
    expect(screen.queryByText(/regenerated/i)).toBeNull();
  }, 240000);

  it('an old/untrusted saved plan is regenerated from the saved inputs, with a notice', async () => {
    await planAndSave();
    fireEvent.click(screen.getByRole('button', { name: /^save$/i }));
    await screen.findByText('Project and floor plans saved.');
    const rows = fake.db.tables.floor_plans as { layout_data: Record<string, unknown> }[];
    delete rows[0].layout_data.version;                           // looks like a legacy plan
    cleanup(); localStorage.clear();
    const { container } = render(<App start="/projects" />);
    fireEvent.click(await screen.findByRole('button', { name: /open/i }));
    await screen.findByTestId('room-summary', undefined, { timeout: 60000 });
    expect(screen.getByText(/regenerated from/i)).toBeTruthy();
    expect(svgText(container)).toContain('Master Bedroom');
    expect(summaryText()).toMatch(/Bedrooms\s*2 \/ 2/);           // regenerated from the SAVED requirements
  }, 240000);

  it('refreshing the page restores the in-progress plan from the draft', async () => {
    const { container } = await planAndSave();
    const before = svgText(container);
    await waitFor(() => expect(localStorage.length).toBeGreaterThan(0));
    cleanup();                                                    // "refresh": drop all React state
    const again = render(<App start="/plan/floor-plan" />);
    await screen.findByTestId('room-summary', undefined, { timeout: 30000 });
    expect(svgText(again.container)).toBe(before);
    expect(summaryText()).toMatch(/Bedrooms\s*2 \/ 2/);
  }, 240000);
});
