/**
 * Runs floor-plan generation in a Web Worker so the page stays responsive, with:
 *  - progress callbacks,
 *  - cancellation (the worker is terminated),
 *  - one worker per request, so a late answer can never belong to a newer request,
 *  - automatic fallback to the (blocking) main-thread engine if the worker cannot start or crashes.
 */
import { generateBuildingPlans, type BuildingParams, type BuildingResult } from './generate';
import type { ClientMessage, GenerationProgress, WorkerMessage } from './generationProtocol';
import { createDefaultWorker } from './defaultWorker';

export interface WorkerLike {
  postMessage(message: ClientMessage): void;
  terminate(): void;
  onmessage: ((e: { data: WorkerMessage }) => void) | null;
  onerror: ((e: unknown) => void) | null;
  onmessageerror?: ((e: unknown) => void) | null;
}

export type GenerationOutcome =
  | { kind: 'result'; result: BuildingResult; via: 'worker' | 'main-thread' }
  | { kind: 'cancelled' };

export interface GenerationHandle { promise: Promise<GenerationOutcome>; cancel: () => void }

export interface StartOptions {
  onProgress?: (p: GenerationProgress) => void;
  /** Injection point for tests; the app uses the real worker. */
  createWorker?: () => WorkerLike | null;
  /** Injection point for tests; defaults to the real engine. */
  fallback?: (params: BuildingParams) => BuildingResult;
}

let nextId = 1;

export function startGeneration(params: BuildingParams, opts: StartOptions = {}): GenerationHandle {
  const id = nextId++;
  const create = opts.createWorker ?? createDefaultWorker;
  const fallback = opts.fallback ?? ((p: BuildingParams) => generateBuildingPlans(p));
  let worker: WorkerLike | null = null;
  let settled = false;
  let resolveFn!: (o: GenerationOutcome) => void;
  let rejectFn!: (e: unknown) => void;
  const promise = new Promise<GenerationOutcome>((res, rej) => { resolveFn = res; rejectFn = rej; });

  const finish = (o: GenerationOutcome) => { if (settled) return; settled = true; cleanup(); resolveFn(o); };
  const fail = (e: unknown) => { if (settled) return; settled = true; cleanup(); rejectFn(e); };
  function cleanup() {
    if (worker) { worker.onmessage = null; worker.onerror = null; try { worker.terminate(); } catch { /* already gone */ } worker = null; }
  }
  const runOnMainThread = () => {
    if (settled) return;
    opts.onProgress?.({ stage: 'fast-search', detail: 'Running on the main thread (background worker unavailable)' });
    // yield once so the loading state can paint before the blocking solve
    setTimeout(() => {
      if (settled) return;
      try { finish({ kind: 'result', result: fallback(params), via: 'main-thread' }); } catch (e) { fail(e); }
    }, 0);
  };

  try {
    worker = create();
  } catch {
    worker = null;
  }
  if (!worker) {
    runOnMainThread();
  } else {
    worker.onmessage = e => {
      const m = e.data;
      if (!m || m.id !== id || settled) return; // ignore anything that is not for THIS request
      if (m.type === 'progress') opts.onProgress?.(m.progress);
      else if (m.type === 'result') finish({ kind: 'result', result: m.result, via: 'worker' });
      else if (m.type === 'error') { cleanup(); runOnMainThread(); }
    };
    worker.onerror = () => { cleanup(); runOnMainThread(); };
    worker.onmessageerror = () => { cleanup(); runOnMainThread(); };
    try {
      worker.postMessage({ type: 'generate', id, params });
    } catch {
      cleanup(); runOnMainThread();
    }
  }

  return {
    promise,
    cancel: () => finish({ kind: 'cancelled' }),
  };
}
