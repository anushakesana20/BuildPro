/// <reference lib="webworker" />
import { handleGenerationMessage, type ClientMessage, type WorkerMessage } from '@/utils/floorplan/generationProtocol';

const ctx = self as unknown as { onmessage: ((e: MessageEvent<ClientMessage>) => void) | null; postMessage: (m: WorkerMessage) => void };
ctx.onmessage = (e: MessageEvent<ClientMessage>) => handleGenerationMessage(e.data, m => ctx.postMessage(m));
