import { createHash } from 'node:crypto';
import type { z } from 'zod';
import { DOCUMENT_REFUSALS, MakhzanCodeSentSchema, MakhzanConfirmedSchema, MakhzanLinkSchema, MakhzanRequestSchema, MakhzanTypeSchema, MakhzanTypesSchema, MakhzanUsageSchema, MASKED_EMAIL, type DeclineReason, type DocumentRefusal, type MakhzanActor, type MakhzanCodeSent, type MakhzanLink, type MakhzanRequest, type MakhzanUsage, type NewRequest } from './contract.js';

/**
 * MUT-2398: MTB3A's client for Makhzan, server to server, acting for the business that asks (`orgId`, an office's profile
 * id). It only ever calls the configured address: ids are checked, redirects are refused, answers are capped and every
 * call has a time limit. Neither error carries what Makhzan wrote, which may name a person or a document.
 */

/** Makhzan answered no. `code` is its error code; `details` only the few fields a screen needs. */
export class MakhzanRefused extends Error {
  constructor(
    readonly status: number,
    readonly code: string,
    readonly details: { retryAfterSeconds?: number; max?: number; used?: number; limit?: number; nextMonthStartsOn?: string; document?: DocumentRefusal; ways?: string[]; email?: string; triesLeft?: number } = {},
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

export interface MakhzanFile {
  bytes: Uint8Array;
  mimeType: string;
  /** Which sending of the document this is; null when Makhzan didn't say. */
  submission: number | null;
}

export interface MakhzanClient {
  createRequest(orgId: string, request: NewRequest, idempotencyKey: string): Promise<MakhzanRequest>;
  getRequest(orgId: string, id: string): Promise<MakhzanRequest>;
  cancelRequest(orgId: string, id: string, by: MakhzanActor, idempotencyKey: string): Promise<MakhzanRequest>;
  remind(orgId: string, id: string, by: MakhzanActor, idempotencyKey: string): Promise<MakhzanRequest>;
  sendBack(orgId: string, id: string, itemId: string, input: { by: MakhzanActor; submission: number; reason: string }, idempotencyKey: string): Promise<MakhzanRequest>;
  /** MAKH-87: a whole document from a client signed in here, its pages in order. Taken is not received: `checking` until it is scanned. */
  handIn(orgId: string, id: string, itemId: string, input: { by: MakhzanActor; files: readonly Uint8Array[] }, idempotencyKey: string): Promise<MakhzanRequest>;
  /** MAKH-87: that client won't send what was asked for. It ends the request; never one with a document to sign. */
  decline(orgId: string, id: string, input: { by: MakhzanActor; reason: DeclineReason; note?: string }, idempotencyKey: string): Promise<MakhzanRequest>;
  /** MAKH-99: a code to the address the office gave for this request, when the person asks for it. */
  confirmationCode(orgId: string, id: string, by: MakhzanActor): Promise<MakhzanCodeSent>;
  /** MAKH-99: the code they typed. Hand it on once: never keep or log it. */
  confirm(orgId: string, id: string, input: { by: MakhzanActor; code: string }): Promise<{ confirmed: true }>;
  /**
   * The link, and the code when the recipient has no email. Hand them on once: never keep or log either. `side` RECIPIENT
   * (MAKH-87, Makhzan 0.25.0): the client asks, so its record doesn't say that the office saw the link, and no code comes.
   */
  link(orgId: string, id: string, by: MakhzanActor, renew: boolean, side?: 'RECIPIENT'): Promise<MakhzanLink>;
  /** A document as sent, or the signed and sealed PDF. */
  file(orgId: string, id: string, itemId: string): Promise<MakhzanFile>;
  documentTypes(orgId: string): Promise<z.infer<typeof MakhzanTypesSchema>>;
  addDocumentType(orgId: string, name: string): Promise<z.infer<typeof MakhzanTypeSchema>>;
  /** MUT-2591: this month's requests. An older Makhzan has no such route and refuses with 404. */
  usage(orgId: string): Promise<MakhzanUsage & { planUrl: string | null }>;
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
const FILE_TIMEOUT_MS = 60_000;
const MAX_JSON_BYTES = 1024 * 1024;
/** Makhzan takes 10 MB for a document; sealing and joining pages add a little. */
export const MAX_MAKHZAN_FILE_BYTES = 15 * 1024 * 1024;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

const idOf = (value: string): string => {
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

export function createMakhzanClient(config: MakhzanConfig): MakhzanClient {
  const doFetch = config.fetch ?? globalThis.fetch;
  const origin = new URL(config.baseUrl).origin;
  const pagesOrigin = new URL(config.pagesUrl ?? config.baseUrl).origin;
  const timeoutMs = config.timeoutMs ?? TIMEOUT_MS;

  interface Call {
    method?: 'GET' | 'POST';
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
    const retryAfterSeconds = positive(error.retryAfterSeconds) ?? positive(nested.retryAfterSeconds);
    const max = positive(error.max) ?? positive(nested.max);
    const used = count(error.used) ?? count(nested.used);
    const limit = count(error.limit) ?? count(nested.limit);
    const nextMonthStartsOn = day(error.nextMonthStartsOn) ?? day(nested.nextMonthStartsOn);
    const document = code === 'DOCUMENT_REFUSED' ? DOCUMENT_REFUSALS.find((r) => r === (error.reason ?? nested.reason)) : undefined;
    const ways = Array.isArray(error.ways) ? error.ways.filter((w): w is string => typeof w === 'string' && /^[a-z_]{1,30}$/.test(w)).slice(0, 10) : undefined;
    const email = typeof error.email === 'string' && MASKED_EMAIL.test(error.email) ? error.email : undefined;
    const triesLeft = count(error.triesLeft);
    return new MakhzanRefused(res.status, code, {
      ...(ways ? { ways } : {}),
      ...(email ? { email } : {}),
      ...(triesLeft === undefined ? {} : { triesLeft }),
      ...(document ? { document } : {}),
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

  /** An address a person is sent to: https, but for a local Makhzan. */
  const openable = (url: string): boolean => new URL(url).protocol === 'https:' || (origin.startsWith('http:') && new URL(url).protocol === 'http:');
  /** Makhzan's own page, or nothing: https (http only where the pages are configured so, on a local Makhzan). */
  const ownPage = (url: string | null | undefined): string | null => (url && URL.canParse(url) && new URL(url).origin === pagesOrigin ? url : null);
  const requests = (orgId: string) => `${idOf(orgId)}/requests`;
  const one = (orgId: string, id: string) => `${requests(orgId)}/${idOf(id)}`;

  return {
    createRequest: async (orgId, request, idempotencyKey) =>
      // A document to sign goes with it, and Makhzan reads it before it answers.
      json(MakhzanRequestSchema, requests(orgId), { method: 'POST', body: request, idempotencyKey, ...(request.items.some((i) => i.kind === 'SIGN') ? { timeoutMs: config.fileTimeoutMs ?? FILE_TIMEOUT_MS } : {}) }),
    getRequest: async (orgId, id) => json(MakhzanRequestSchema, one(orgId, id)),
    cancelRequest: async (orgId, id, cancelledBy, idempotencyKey) => json(MakhzanRequestSchema, `${one(orgId, id)}/cancel`, { method: 'POST', body: { cancelledBy }, idempotencyKey }),
    remind: async (orgId, id, remindedBy, idempotencyKey) => json(MakhzanRequestSchema, `${one(orgId, id)}/remind`, { method: 'POST', body: { remindedBy }, idempotencyKey }),
    sendBack: async (orgId, id, itemId, { by, submission, reason }, idempotencyKey) =>
      json(MakhzanRequestSchema, `${one(orgId, id)}/items/${idOf(itemId)}/send-back`, { method: 'POST', body: { sentBackBy: by, submission, reason }, idempotencyKey }),
    async handIn(orgId, id, itemId, { by, files }, idempotencyKey) {
      const form = new FormData();
      form.set('by', JSON.stringify(by));
      // Makhzan judges a file by its content and ignores its name.
      for (const bytes of files) form.append('files', new Blob([bytes.slice().buffer as ArrayBuffer]), 'page');
      return json(MakhzanRequestSchema, `${one(orgId, id)}/items/${idOf(itemId)}/submission`, { method: 'POST', form, idempotencyKey, timeoutMs: config.fileTimeoutMs ?? FILE_TIMEOUT_MS });
    },
    decline: async (orgId, id, input, idempotencyKey) => json(MakhzanRequestSchema, `${one(orgId, id)}/decline`, { method: 'POST', body: input, idempotencyKey }),
    confirmationCode: async (orgId, id, by) => json(MakhzanCodeSentSchema, `${one(orgId, id)}/confirmation/code`, { method: 'POST', body: { by } }),
    confirm: async (orgId, id, { by, code }) => json(MakhzanConfirmedSchema, `${one(orgId, id)}/confirmation`, { method: 'POST', body: { by, code } }),
    async link(orgId, id, requestedBy, renew, side) {
      const link = await json(MakhzanLinkSchema, `${one(orgId, id)}/link`, { method: 'POST', body: { requestedBy, renew, ...(side ? { side } : {}) } });
      if (!openable(link.url)) throw new MakhzanUnavailable('unexpected_answer');
      return link;
    },
    async file(orgId, id, itemId) {
      const { res, bytes } = await call(`${one(orgId, id)}/items/${idOf(itemId)}/file`, { timeoutMs: config.fileTimeoutMs ?? FILE_TIMEOUT_MS, maxBytes: MAX_MAKHZAN_FILE_BYTES });
      const sha256 = res.headers.get('makhzan-sha256');
      if (sha256 && sha256.toLowerCase() !== createHash('sha256').update(bytes).digest('hex')) throw new MakhzanUnavailable('damaged_file');
      const submission = res.headers.get('makhzan-submission');
      return { bytes, mimeType: (res.headers.get('content-type') ?? '').split(';')[0]!.trim().toLowerCase(), submission: submission && /^\d{1,6}$/.test(submission) ? Number(submission) : null };
    },
    async documentTypes(orgId) {
      const list = await json(MakhzanTypesSchema, `${idOf(orgId)}/document-types`);
      return { ...list, manageUrl: list.manageUrl && openable(list.manageUrl) ? list.manageUrl : null };
    },
    async usage(orgId) {
      const usage = await json(MakhzanUsageSchema, `${idOf(orgId)}/usage`);
      return { ...usage, planUrl: ownPage(usage.planUrl) };
    },
    addDocumentType: async (orgId, name) => json(MakhzanTypeSchema, `${idOf(orgId)}/document-types`, { method: 'POST', body: { name } }),
  };
}
