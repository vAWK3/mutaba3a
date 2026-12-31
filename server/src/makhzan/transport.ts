import type { z } from 'zod';
import { DOCUMENT_REFUSALS, MASKED_EMAIL, type DocumentRefusal } from './contract.js';

/**
 * MUT-2398: how MTB3A calls Makhzan, shared by the requests (client.ts) and the kept papers (paper-copies.ts, MUT-2496).
 * Only the configured address: ids are checked, redirects are refused, answers are capped and every call has a time
 * limit. Neither error carries what Makhzan wrote, which may name a person or a document.
 */

/** Makhzan answered no. `code` is its error code; `details` only the few fields a screen needs. */
export class MakhzanRefused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: { retryAfterSeconds?: number; max?: number; used?: number; limit?: number; nextMonthStartsOn?: string; document?: DocumentRefusal; ways?: string[]; email?: string; triesLeft?: number; reason?: 'NOT_ENABLED' } = {},
  ) {
    super(`Makhzan refused: ${code}`);
    this.name = 'MakhzanRefused';
  }
}

/** No usable answer: unreachable, too slow, too large, 5xx, a wrong key. Nothing is known about what happened there. */
export class MakhzanUnavailable extends Error {
  constructor(readonly reason: string) {
    super(`Makhzan is unavailable: ${reason}`);
    this.name = 'MakhzanUnavailable';
  }
}

export interface MakhzanConfig {
  baseUrl: string;
  /** `mtb3a.<secret>`, as Makhzan gives it. Never logged. */
  serviceKey: string;
  /** Where Makhzan's pages are, when not at `baseUrl` (production serves them apart). A plan page anywhere else is dropped. */
  pagesUrl?: string;
  fetch?: typeof globalThis.fetch;
  timeoutMs?: number;
  fileTimeoutMs?: number;
}

const TIMEOUT_MS = 6_000;
export const MAKHZAN_FILE_TIMEOUT_MS = 60_000;
const MAX_JSON_BYTES = 1024 * 1024;
/** Makhzan takes 10 MB for a document; sealing and joining pages add a little. */
export const MAX_MAKHZAN_FILE_BYTES = 15 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export const idOf = (value: string): string => {
  if (!UUID.test(value)) throw new MakhzanUnavailable('bad_id');
  return value;
};
const count = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value >= 0 ? value : undefined);
const day = (value: unknown): string | undefined => (typeof value === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(value) ? value : undefined);
const positive = (value: unknown): number | undefined => (typeof value === 'number' && Number.isInteger(value) && value > 0 ? value : undefined);

/** The body, or null past `max` bytes: read as it arrives, so an endless answer is dropped at the cap. */
async function readCapped(res: Response, max: number): Promise<Uint8Array | null> {
  if (Number(res.headers.get('content-length') ?? 0) > max) {
    await res.body?.cancel().catch(() => {});
    return null;
  }
  const chunks: Uint8Array[] = [];
  let size = 0;
  if (res.body) {
    const reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      size += value.byteLength;
      if (size > max) {
        await reader.cancel().catch(() => {});
        return null;
      }
      chunks.push(value);
    }
  }
  return new Uint8Array(Buffer.concat(chunks));
}

/** One call to Makhzan under its business's address: `call` for the bytes, `json` for an answer that fits its schema. */
export function makhzanTransport(config: MakhzanConfig) {
  const doFetch = config.fetch ?? globalThis.fetch;
  const origin = new URL(config.baseUrl).origin;
  const timeoutMs = config.timeoutMs ?? TIMEOUT_MS;

  interface Call {
    method?: 'GET' | 'POST' | 'PUT' | 'DELETE';
    body?: unknown;
    /** Sent as multipart instead of `body`. */
    form?: FormData;
    idempotencyKey?: string;
    timeoutMs?: number;
    maxBytes?: number;
  }

  /** The answer's bytes on 2xx; every other end is one of the two errors. The time limit covers the body too. */
  async function call(path: string, options: Call = {}): Promise<{ res: Response; bytes: Uint8Array }> {
    try {
      const res = await doFetch(`${origin}/v1/orgs/${path}`, {
        method: options.method ?? 'GET',
        redirect: 'manual',
        signal: AbortSignal.timeout(options.timeoutMs ?? timeoutMs),
        headers: {
          'x-service-key': config.serviceKey,
          ...(options.body === undefined ? {} : { 'content-type': 'application/json' }),
          ...(options.idempotencyKey ? { 'idempotency-key': options.idempotencyKey } : {}),
        },
        ...(options.form ? { body: options.form } : options.body === undefined ? {} : { body: JSON.stringify(options.body) }),
      });
      const bytes = await readCapped(res, res.ok ? (options.maxBytes ?? MAX_JSON_BYTES) : MAX_JSON_BYTES);
      if (res.ok) {
        if (!bytes) throw new MakhzanUnavailable('too_large');
        return { res, bytes };
      }
      throw refusalOf(res, bytes);
    } catch (err) {
      if (err instanceof MakhzanRefused || err instanceof MakhzanUnavailable) throw err;
      throw new MakhzanUnavailable(err instanceof Error && err.name === 'TimeoutError' ? 'timeout' : 'unreachable');
    }
  }

  function refusalOf(res: Response, bytes: Uint8Array | null): Error {
    // A redirect, our key refused, or a server error: nothing a person can act on.
    const error = (jsonOf(bytes) as { error?: Record<string, unknown> } | null)?.error;
    // MAKH-99: Makhzan is there, and only its mail failed.
    const mailFailed = res.status === 502 && error?.code === 'MAIL_FAILED';
    if (!mailFailed && (res.status < 400 || res.status >= 500 || res.status === 401)) return new MakhzanUnavailable(`status_${res.status}`);
    const code = typeof error?.code === 'string' && /^[A-Z][A-Z_]{1,39}$/.test(error.code) ? error.code : null;
    if (!error || !code) return new MakhzanUnavailable(`status_${res.status}`);
    const nested = (typeof error.details === 'object' && error.details !== null ? error.details : {}) as Record<string, unknown>;
    const retryAfterSeconds = positive(error.retryAfterSeconds) ?? positive(nested.retryAfterSeconds) ?? positive(Number(res.headers.get('retry-after') ?? 0));
    const max = positive(error.max) ?? positive(nested.max);
    const used = count(error.used) ?? count(nested.used);
    const limit = count(error.limit) ?? count(nested.limit);
    const nextMonthStartsOn = day(error.nextMonthStartsOn) ?? day(nested.nextMonthStartsOn);
    const document = code === 'DOCUMENT_REFUSED' ? DOCUMENT_REFUSALS.find((r) => r === (error.reason ?? nested.reason)) : undefined;
    const ways = Array.isArray(error.ways) ? error.ways.filter((w): w is string => typeof w === 'string' && /^[a-z_]{1,30}$/.test(w)).slice(0, 10) : undefined;
    const email = typeof error.email === 'string' && MASKED_EMAIL.test(error.email) ? error.email : undefined;
    const triesLeft = count(error.triesLeft);
    // MUT-2496: Makhzan keeps no files for this business yet.
    const notEnabled = (error.reason ?? nested.reason) === 'NOT_ENABLED';
    return new MakhzanRefused(res.status, code, {
      ...(ways ? { ways } : {}),
      ...(email ? { email } : {}),
      ...(triesLeft === undefined ? {} : { triesLeft }),
      ...(document ? { document } : {}),
      ...(notEnabled ? { reason: 'NOT_ENABLED' as const } : {}),
      ...(retryAfterSeconds ? { retryAfterSeconds } : {}),
      ...(max ? { max } : {}),
      ...(used === undefined ? {} : { used }),
      ...(limit === undefined ? {} : { limit }),
      ...(nextMonthStartsOn ? { nextMonthStartsOn } : {}),
    });
  }

  function jsonOf(bytes: Uint8Array | null): unknown {
    try {
      return bytes ? JSON.parse(Buffer.from(bytes).toString('utf8')) : null;
    } catch {
      return null;
    }
  }

  async function json<T extends z.ZodType>(schema: T, path: string, options?: Call): Promise<z.infer<T>> {
    const { bytes } = await call(path, options);
    const parsed = schema.safeParse(jsonOf(bytes));
    if (!parsed.success) throw new MakhzanUnavailable('unexpected_answer');
    return parsed.data;
  }

  return { call, json, origin };
}
