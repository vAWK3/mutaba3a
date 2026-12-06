import { parentPort, workerData } from 'node:worker_threads';
import { renderThumbnail } from './render.js';

/**
 * MUT-1332 (ADR-462): the worker thread's entry. One render per worker: the parent creates it with heap limits and a
 * wall-clock timeout (`sandbox.ts`) and terminates it after. Nothing here touches the store, the bucket or the network.
 */
const { bytes, mimeType } = workerData as { bytes: Uint8Array; mimeType: string };
const result = await renderThumbnail(bytes, mimeType);
parentPort?.postMessage(result, result.kind === 'READY' ? [result.webp.buffer as ArrayBuffer] : []);
