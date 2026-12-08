import { Worker } from 'node:worker_threads';
import type { RenderResult } from './render.js';

/** Imported only by index.ts: node:worker_threads must stay out of app.ts, which the signed-out portal bundles. */

/**
 * MUT-1332 (ADR-462, AC5): renders one receipt in a worker thread of its own, so a hostile or huge PDF can't take the
 * API's heap or event loop: the worker gets a 256 MB heap, and is terminated at the time limit (FAILED `timeout`).
 * A worker that dies (out of memory, a native crash that Node reports) is FAILED `crashed`. One worker per render.
 */
export const RENDER_TIMEOUT_MS = 10_000;
export const RENDER_HEAP_MB = 256;

export type RenderInWorker = (bytes: Uint8Array, mimeType: string) => Promise<RenderResult>;

/** Built (`dist/…/sandbox.js`): the compiled worker beside it. Source (tests, tsx): the .ts file through tsx's loader. */
function workerEntry(): { url: URL; execArgv: string[] } {
  const fromSource = import.meta.url.endsWith('.ts');
  return { url: new URL(fromSource ? './worker.ts' : './worker.js', import.meta.url), execArgv: fromSource ? ['--import', 'tsx'] : [] };
}

export function createRenderSandbox(options: { timeoutMs?: number; heapMb?: number } = {}): RenderInWorker {
  const timeoutMs = options.timeoutMs ?? RENDER_TIMEOUT_MS;
  const heapMb = options.heapMb ?? RENDER_HEAP_MB;
  return (bytes, mimeType) =>
    new Promise<RenderResult>((resolve) => {
      const entry = workerEntry();
      const copy = new Uint8Array(bytes);
      const worker = new Worker(entry.url, {
        workerData: { bytes: copy, mimeType },
        transferList: [copy.buffer as ArrayBuffer],
        execArgv: entry.execArgv,
        resourceLimits: { maxOldGenerationSizeMb: heapMb, maxYoungGenerationSizeMb: 32 },
      });
      let settled = false;
      const done = (result: RenderResult) => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        void worker.terminate();
        resolve(result);
      };
      const timer = setTimeout(() => done({ kind: 'FAILED', code: 'timeout' }), timeoutMs);
      worker.once('message', (result: RenderResult) => done(result));
      worker.once('error', (err) => done({ kind: 'FAILED', code: err && (err as { code?: string }).code === 'ERR_WORKER_OUT_OF_MEMORY' ? 'memory' : 'crashed' }));
      worker.once('exit', () => done({ kind: 'FAILED', code: 'crashed' }));
    });
}
