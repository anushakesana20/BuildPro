import type { WorkerLike } from './generationClient';

/**
 * Creates the real module Web Worker. The `new Worker(new URL(...))` form must stay literal so Vite can bundle the worker.
 * Returns null where Workers do not exist (tests, very old browsers) so the client falls back to the main thread.
 */
export function createDefaultWorker(): WorkerLike | null {
  if (typeof Worker === 'undefined') return null;
  return new Worker(new URL('../../workers/generation.worker.ts', import.meta.url), { type: 'module' }) as unknown as WorkerLike;
}
