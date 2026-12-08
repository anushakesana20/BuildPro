/**
 * Message protocol between the UI (generationClient) and the generation Web Worker. Kept free of any browser API so it can be
 * unit-tested in Node and reused by the main-thread fallback.
 */
import { generateBuildingPlans, type BuildingParams, type BuildingResult } from './generate';

export type GenerationStage = 'checking' | 'fast-search' | 'alternative-layouts' | 'deep-search' | 'validating';
export interface GenerationProgress { stage: GenerationStage; detail?: string; step?: number; steps?: number }

export type ClientMessage = { type: 'generate'; id: number; params: BuildingParams };
export type WorkerMessage =
  | { type: 'progress'; id: number; progress: GenerationProgress }
  | { type: 'result'; id: number; result: BuildingResult }
  | { type: 'error'; id: number; message: string };

/** Off the main thread there is no freeze risk, so the worker lifts the deep-search area limit. */
export const WORKER_OPTIONS = { deepSearchMaxArea: Infinity } as const;

/** Runs one request and reports through `post`. Used by the worker entry point (and by tests). */
export function handleGenerationMessage(msg: ClientMessage, post: (m: WorkerMessage) => void): void {
  if (!msg || msg.type !== 'generate') return;
  try {
    const result = generateBuildingPlans(msg.params, {
      ...WORKER_OPTIONS,
      onProgress: progress => post({ type: 'progress', id: msg.id, progress }),
    });
    post({ type: 'result', id: msg.id, result });
  } catch (e) {
    post({ type: 'error', id: msg.id, message: e instanceof Error ? e.message : String(e) });
  }
}

/** Human-readable text for a progress update (shown in the loading panel). */
export function describeProgress(p: GenerationProgress | null): string {
  if (!p) return 'Starting…';
  switch (p.stage) {
    case 'checking': return 'Checking plot and room requirements…';
    case 'fast-search': return 'Searching for a layout…';
    case 'alternative-layouts': return `Trying alternative room arrangements${p.step && p.steps ? ` (${p.step} of ${p.steps})` : ''}…`;
    case 'deep-search': return 'Running an extended search for a harder layout — this can take up to a minute…';
    case 'validating': return 'Validating the layout…';
  }
}
