import { describe, it, expect } from 'vitest';
import { startGeneration, type WorkerLike } from '../generationClient';
import { handleGenerationMessage, describeProgress, type ClientMessage, type WorkerMessage } from '../generationProtocol';
import type { BuildingParams, BuildingResult } from '../generate';
import { plot, req } from './helpers';

/**
 * SIMULATED worker tests: the "worker" is an in-process object that runs the REAL protocol handler (and therefore the real engine)
 * and delivers messages asynchronously, like a Worker would. They verify the client's logic (progress, cancel, stale answers,
 * fallback). They do NOT prove that Vite bundles/starts the real Web Worker in a browser.
 */
class FakeWorker implements WorkerLike {
  onmessage: ((e: { data: WorkerMessage }) => void) | null = null;
  onerror: ((e: unknown) => void) | null = null;
  terminated = false;
  constructor(private mode: 'real' | 'silent' | 'crash' | 'wrong-id' = 'real') {}
  postMessage(msg: ClientMessage) {
    if (this.mode === 'silent') return;
    setTimeout(() => {
      if (this.terminated) return;
      if (this.mode === 'crash') { this.onerror?.(new Error('boom')); return; }
      handleGenerationMessage(this.mode === 'wrong-id' ? { ...msg, id: msg.id + 999 } : msg, m => { if (!this.terminated) this.onmessage?.({ data: m }); });
    }, 0);
  }
  terminate() { this.terminated = true; }
}
const params = (floors = 1): BuildingParams => ({ plot: plot(40, 60, floors), requirements: req(['living', 'kitchen'], 2, 1), houseType: 'Modern House', totalFloors: floors });
const fakeResult = { plans: null, warnings: [{ message: 'fallback-used', suggestions: [] }], validation: { valid: false, errors: [], warnings: [] } } as unknown as BuildingResult;

describe('generation client (simulated worker)', () => {
  it('returns the real engine result through the protocol and reports progress', async () => {
    const stages: string[] = [];
    const h = startGeneration(params(), { createWorker: () => new FakeWorker(), onProgress: p => stages.push(p.stage) });
    const o = await h.promise;
    expect(o.kind).toBe('result');
    if (o.kind === 'result') { expect(o.via).toBe('worker'); expect(o.result.plans).not.toBeNull(); expect(o.result.plans!.length).toBe(1); }
    expect(stages).toContain('checking'); expect(stages).toContain('fast-search');
  }, 60000);
  it('worker result equals the main-thread engine result (same geometry)', async () => {
    const { generateBuildingPlans } = await import('../generate');
    const direct = generateBuildingPlans(params());
    const o = await startGeneration(params(), { createWorker: () => new FakeWorker() }).promise;
    expect(o.kind).toBe('result');
    if (o.kind === 'result') expect(JSON.stringify(o.result.plans!.map(p => p.rooms))).toBe(JSON.stringify(direct.plans!.map(p => p.rooms)));
  }, 60000);
  it('cancel resolves as cancelled and terminates the worker; a late answer is ignored', async () => {
    const w = new FakeWorker('real');
    const h = startGeneration(params(), { createWorker: () => w });
    h.cancel();
    expect((await h.promise).kind).toBe('cancelled');
    expect(w.terminated).toBe(true);
    await new Promise(r => setTimeout(r, 30)); // nothing may throw / resolve twice
  });
  it('messages carrying another request id are ignored (no stale result)', async () => {
    let used = 0;
    const h = startGeneration(params(), { createWorker: () => new FakeWorker('wrong-id'), fallback: () => { used++; return fakeResult; } });
    const timer = new Promise<'timeout'>(r => setTimeout(() => r('timeout'), 300));
    const r = await Promise.race([h.promise, timer]);
    expect(r).toBe('timeout'); expect(used).toBe(0);
    h.cancel();
  });
  it('falls back to the main thread when the worker crashes', async () => {
    const o = await startGeneration(params(), { createWorker: () => new FakeWorker('crash'), fallback: () => fakeResult }).promise;
    expect(o.kind).toBe('result');
    if (o.kind === 'result') { expect(o.via).toBe('main-thread'); expect(o.result.warnings[0].message).toBe('fallback-used'); }
  });
  it('falls back when no worker can be created (factory returns null or throws)', async () => {
    for (const create of [() => null, () => { throw new Error('no workers'); }]) {
      const o = await startGeneration(params(), { createWorker: create as () => WorkerLike | null, fallback: () => fakeResult }).promise;
      expect(o.kind === 'result' && o.via === 'main-thread').toBe(true);
    }
  });
  it('rejects (does not hang) if both the worker and the fallback fail', async () => {
    let threw = false;
    try { await startGeneration(params(), { createWorker: () => null, fallback: () => { throw new Error('engine exploded'); } }).promise; } catch (e) { threw = String(e).includes('engine exploded'); }
    expect(threw).toBe(true);
  });
  it('two overlapping requests: cancelling the first leaves the second intact', async () => {
    const a = startGeneration(params(), { createWorker: () => new FakeWorker() });
    const b = startGeneration(params(2), { createWorker: () => new FakeWorker() });
    a.cancel();
    expect((await a.promise).kind).toBe('cancelled');
    const ob = await b.promise;
    expect(ob.kind === 'result' && ob.result.plans?.length === 2).toBe(true);
  }, 90000);
  it('progress text is human readable for every stage', () => {
    for (const s of ['checking', 'fast-search', 'alternative-layouts', 'deep-search', 'validating'] as const) expect(describeProgress({ stage: s }).length).toBeGreaterThan(10);
    expect(describeProgress(null)).toMatch(/Starting/);
  });
});
