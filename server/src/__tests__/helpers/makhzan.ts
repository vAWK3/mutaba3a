import { createHash, createHmac, randomUUID } from 'node:crypto';
import { createMakhzanClient } from '../../makhzan/client.js';
import { createPaperCopies } from '../../makhzan/paper-copies.js';

/**
 * MUT-2398: a stand-in for Makhzan's API behind the real client, by its contract (server/openapi.yaml 0.11.0): the key,
 * one business never seeing another's requests, the Idempotency-Key, versions, files and saved types.
 */
export const MAKHZAN_URL = 'https://makhzan.example.test';
export const MAKHZAN_KEY = 'mtb3a.not-a-real-key-for-tests';
export const HOOK_SECRET = 'not-a-real-webhook-secret-for-tests';
export const LINK = 'https://makhzan.example.test/r#SECRET-LINK-PART';
export const CODE = '482913';
export const MASKED = 'q•••@example.test';
export const NEXT_MONTH = '2026-12-01';
export const PDF = new TextEncoder().encode('%PDF-1.4 a made-up document');

/* eslint-disable @typescript-eslint/no-explicit-any */
type Loose = any;
interface Held {
  orgId: string;
  view: Loose;
  files: Map<string, { bytes: Uint8Array; type: string; submission: number }>;
}

export class FakeMakhzan {
  readonly requests = new Map<string, Held>();
  readonly types = new Map<string, Array<{ id: string; name: string; removed: boolean }>>();
  readonly calls: Array<{ method: string; path: string; body: Loose; key: string | null }> = [];
  readonly #replies = new Map<string, { body: string; status: number; reply: string }>();
  manageUrl: string | null = null;
  /** MUT-2591: this month's requests, every business's alike. Null: a Makhzan from before the usage route. */
  month: { used: number; limit: number | null; planUrl?: unknown } | null = null;
  /** Set: every call fails this way. */
  down: 'unreachable' | 'slow' | 500 | 401 | null = null;
  /** Runs before a call is answered. */
  before: ((path: string) => void | Promise<void>) | null = null;
  /** The answer is lost on its way back, once. */
  loseNextAnswer = false;
  /** A page of what is handed in does not open. */
  unreadable = false;
  /** The next answer of the client's is refused this way, before anything else. */
  refuseAnswer: [status: number, code: string, extra?: Loose] | null = null;
  /** How often the client's own page was opened: each has an address of its own (MAKH-99). */
  openings = 0;
  /** MAKH-99: whether a person confirms before their first answer at an office. `forbidden`: this app has no right to answers. */
  confirm: 'off' | 'first' | 'cannot' | 'forbidden' = 'off';
  /** Who confirmed, by office and person. */
  readonly confirmed = new Set<string>();
  /** Codes that went out. */
  mailed = 0;
  /** The next call to a confirmation route is refused this way. */
  refuseConfirming: [status: number, code: string, extra?: Loose] | null = null;

  readonly client = createMakhzanClient({ baseUrl: MAKHZAN_URL, serviceKey: MAKHZAN_KEY, timeoutMs: 50, fileTimeoutMs: 50, fetch: (input, init) => this.fetch(String(input), init) });

  // MUT-2496: kept files (contract 1.2). By business and id; what was erased is remembered, also when it was never here.
  readonly kept = new Map<string, Map<string, Loose>>();
  readonly erased = new Set<string>();
  /** What the scan says of the bytes that come in. */
  scan: 'clean' | 'checking' | 'infected' = 'clean';
  /** The next kept-files calls are refused this way, in order. */
  readonly refuseFiles: Array<[status: number, code: string, extra?: Loose, headers?: Record<string, string>]> = [];
  /** Answers with another file's sha256. */
  wrongSha = false;
  readonly papers = createPaperCopies({ baseUrl: MAKHZAN_URL, serviceKey: MAKHZAN_KEY, timeoutMs: 50, fileTimeoutMs: 50, fetch: (input, init) => this.fetch(String(input), init) });
  keptOf(orgId: string): Loose[] {
    return [...(this.kept.get(orgId)?.values() ?? [])];
  }

  async #files(orgId: string, method: string, id: string | undefined, form: FormData | null, body: Loose, query: URLSearchParams): Promise<Response> {
    const refused = this.refuseFiles.shift();
    if (refused) return no(...refused);
    const files = this.kept.get(orgId) ?? new Map<string, Loose>();
    this.kept.set(orgId, files);
    if (method === 'POST' && id === 'erase') {
      if (!body.all) return no(400, 'VALIDATION_FAILED');
      this.erased.add(orgId);
      const erased = files.size;
      files.clear();
      return yes({ erased });
    }
    if (method === 'DELETE') {
      this.erased.add(`${orgId}/${id}`);
      return yes({ erased: files.delete(id!) ? 1 : 0 });
    }
    if (method === 'GET' && !id) {
      const all = [...files.values()].sort((a, b) => a.fileId.localeCompare(b.fileId));
      const from = Number(query.get('cursor') ?? 0);
      return yes({ files: all.slice(from, from + 2), next: from + 2 < all.length ? String(from + 2) : null });
    }
    if (this.erased.has(orgId) || this.erased.has(`${orgId}/${id}`)) return no(409, 'ERASED');
    const { sha256: sha, ...meta } = JSON.parse(form!.get('meta') as string);
    const file = form!.get('file') as File | null;
    const known = files.get(id!);
    if (known) {
      if (known.sha256 !== sha) return no(409, 'DIFFERENT_FILE');
      const was = JSON.stringify([known.kind, known.name, known.state, known.issuedOn, known.expiresOn]);
      const now = JSON.stringify([meta.kind, meta.name, meta.state, meta.issuedOn, meta.expiresOn]);
      if (meta.revision === known.revision && was !== now) return no(409, 'REVISION_CONFLICT');
      if (meta.revision > known.revision) files.set(id!, { fileId: id, sha256: sha, size: known.size, type: known.type, scan: known.scan, ...meta });
      return this.#keptAnswer(files.get(id!));
    }
    if (!file) return no(409, 'FILE_NEEDED');
    const bytes = new Uint8Array(await file.arrayBuffer());
    if (sha256(bytes) !== sha) return no(400, 'VALIDATION_FAILED');
    if (this.scan === 'infected') return no(422, 'FILE_INFECTED');
    files.set(id!, { fileId: id, sha256: sha, size: bytes.byteLength, type: 'application/pdf', scan: this.scan, ...meta });
    return this.#keptAnswer(files.get(id!));
  }
  #keptAnswer = (file: Loose): Response => yes(this.wrongSha ? { ...file, sha256: 'f'.repeat(64) } : file);

  async fetch(url: string, init: RequestInit = {}): Promise<Response> {
    const { origin, pathname, searchParams } = new URL(url);
    if (origin !== MAKHZAN_URL) throw new Error(`called ${origin}`);
    const headers = new Headers(init.headers);
    // MAKH-87: pages come as multipart, and the key goes with who sent them and what is in them.
    const form = init.body instanceof FormData ? init.body : null;
    const pages = form ? await Promise.all((form.getAll('files') as File[]).map(async (f) => new Uint8Array(await f.arrayBuffer()))) : [];
    const kept = pathname.split('/')[4] === 'files';
    const body = form && kept ? { meta: JSON.parse(form.get('meta') as string), file: form.has('file') } : form ? { by: JSON.parse(form.get('by') as string), pages } : init.body ? JSON.parse(init.body as string) : null;
    this.calls.push({ method: init.method ?? 'GET', path: pathname, body, key: headers.get('idempotency-key') });
    await this.before?.(pathname);
    if (this.down === 'unreachable') throw new TypeError('fetch failed');
    if (this.down === 'slow') return new Promise((_, reject) => init.signal!.addEventListener('abort', () => reject(init.signal!.reason)));
    if (this.down) return no(this.down, 'INTERNAL');
    if (headers.get('x-service-key') !== MAKHZAN_KEY) return no(401, 'UNAUTHENTICATED');
    if (kept) {
      const [, , , orgId, , fileId] = pathname.split('/');
      const res = await this.#files(orgId!, init.method ?? 'GET', fileId, form, body, searchParams);
      if (!this.loseNextAnswer) return res;
      this.loseNextAnswer = false;
      throw new TypeError('socket hang up');
    }
    const key = headers.get('idempotency-key');
    const seen = key ? this.#replies.get(key) : undefined;
    const asked = `${pathname}\n${form ? JSON.stringify([body.by.id, ...pages.map(sha256)]) : (init.body as string)}`;
    if (seen) return seen.body === asked ? new Response(seen.reply, { status: seen.status }) : no(409, 'IDEMPOTENCY_CONFLICT');
    const res = this.#answer(init.method ?? 'GET', pathname.split('/').slice(3), body);
    // Refused for the month: nothing was made, and the same key works once there is room. Nor is a refused answer of the client's kept.
    const refusedAnswer = !res.ok && /\/(submission|decline)$/.test(pathname);
    if (key && !refusedAnswer && !(res.status === 409 && (await res.clone().text()).includes('MONTHLY_LIMIT'))) this.#replies.set(key, { body: asked, status: res.status, reply: await res.clone().text() });
    if (this.loseNextAnswer) {
      this.loseNextAnswer = false;
      throw new TypeError('socket hang up');
    }
    return res;
  }

  #answer(method: string, [orgId, what, id, action, itemId, itemAction]: string[], body: Loose): Response {
    if (what === 'document-types') {
      const list = this.types.get(orgId!) ?? [];
      this.types.set(orgId!, list);
      if (method === 'GET') return yes({ types: list, manageUrl: this.manageUrl });
      if (list.filter((t) => !t.removed).length >= 100) return no(409, 'TOO_MANY_TYPES', { max: 100 });
      const known = list.find((t) => t.name.toLowerCase() === body.name.toLowerCase());
      if (known) {
        known.removed = false;
        return yes(known);
      }
      const made = { id: randomUUID(), name: body.name, removed: false };
      list.push(made);
      return yes(made, 201);
    }
    if (what === 'usage' && this.month) return yes({ ...this.month, nextMonthStartsOn: NEXT_MONTH, plan: null });
    if (method === 'POST' && !id) return this.#create(orgId!, body);
    const held = this.requests.get(id!);
    if (!held || held.orgId !== orgId) return no(404, 'NOT_FOUND');
    const { view } = held;
    const open = view.status === 'PENDING' || view.status === 'IN_PROGRESS';
    if (!action) return yes(view);
    if (action === 'link') return open ? yes({ url: body.side === 'RECIPIENT' ? `${LINK}.opening-${++this.openings}` : LINK, expiresAt: '2027-01-24T10:00:00.000Z', ...(view.recipient.email ? {} : { code: CODE }) }) : no(409, 'REQUEST_CLOSED');
    if (action === 'cancel') {
      if (!open) return no(409, 'REQUEST_CLOSED');
      return yes(this.change(id!, { status: 'CANCELLED' }));
    }
    if (action === 'erase') {
      if (open) return no(409, 'REQUEST_OPEN');
      this.requests.delete(id!);
      return yes({ ok: true });
    }
    if (action === 'remind') {
      if (!view.recipient.email) return no(409, 'NO_EMAIL');
      if (view.remindedAt) return no(409, 'REMINDED', { retryAfterSeconds: 3600 });
      return yes(this.change(id!, { remindedAt: '2026-11-06T10:00:00.000Z' }));
    }
    if (action === 'confirmation') {
      if (this.confirm === 'forbidden') return no(403, 'FORBIDDEN');
      if (this.refuseConfirming) {
        const [status, code, extra] = this.refuseConfirming;
        this.refuseConfirming = null;
        return no(status, code, extra);
      }
      if (!open) return no(409, 'REQUEST_CLOSED');
      if (this.confirm === 'cannot') return no(403, 'CANNOT_CONFIRM', { ways: [] });
      const who = `${orgId}\n${body.by.id}`;
      if (this.confirmed.has(who)) return yes({ confirmed: true });
      if (itemId === 'code') {
        this.mailed += 1;
        return yes({ confirmed: false, email: MASKED, minutes: 10 });
      }
      if (!this.mailed) return no(403, 'CODE_EXPIRED');
      if (body.code !== CODE) return no(403, 'CODE_WRONG', { triesLeft: 4 });
      this.confirmed.add(who);
      return yes({ confirmed: true });
    }
    if (this.refuseAnswer && (action === 'decline' || itemAction === 'submission')) {
      const [status, code, extra] = this.refuseAnswer;
      this.refuseAnswer = null;
      return no(status, code, extra);
    }
    if (action === 'decline') {
      if (!open) return no(409, 'REQUEST_CLOSED');
      if (view.items.some((i: Loose) => i.kind === 'SIGN')) return no(409, 'NOT_AN_UPLOAD');
      const refused = this.#unconfirmed(orgId!, body.by.id);
      if (refused) return refused;
      return yes(this.change(id!, { status: 'DECLINED', declineReason: body.reason, declineNote: body.note ?? null }));
    }
    const item = view.items.find((i: Loose) => i.id === itemId);
    if (!item) return no(404, 'NOT_FOUND');
    if (itemAction === 'file') {
      const file = held.files.get(itemId!);
      if (!file || (item.status !== 'SUBMITTED' && item.status !== 'SIGNED')) return no(404, 'NOT_FOUND');
      return new Response(file.bytes.slice().buffer as ArrayBuffer, { headers: { 'content-type': file.type, 'makhzan-submission': String(file.submission) } });
    }
    if (itemAction === 'submission') {
      if (item.kind !== 'UPLOAD') return no(409, 'NOT_AN_UPLOAD');
      if (!open) return no(409, 'REQUEST_CLOSED');
      if (item.status === 'SUBMITTED' || item.checking) return no(409, 'ALREADY_SENT');
      const refused = this.#unconfirmed(orgId!, body.by.id);
      if (refused) return refused;
      if (this.unreadable) return no(422, 'UNREADABLE');
      // Taken and being scanned: no version, as no event goes out yet. `upload` is the scan's yes.
      Object.assign(item, { checking: true, status: 'PENDING', rejectReason: null, problem: null });
      return yes(view);
    }
    if (item.status !== 'SUBMITTED' || item.submission !== body.submission) return no(409, 'DOCUMENT_CHANGED');
    Object.assign(item, { status: 'REJECTED', rejectReason: body.reason });
    return yes(this.change(id!, { status: 'IN_PROGRESS' }));
  }

  #unconfirmed(orgId: string, person: string): Response | null {
    if (this.confirm === 'forbidden') return no(403, 'FORBIDDEN');
    if (this.confirm === 'off' || this.confirmed.has(`${orgId}\n${person}`)) return null;
    return this.confirm === 'cannot' ? no(403, 'CANNOT_CONFIRM', { ways: [] }) : no(403, 'CONFIRM_FIRST', { ways: ['code'], email: MASKED });
  }

  #create(orgId: string, body: Loose): Response {
    const types = this.types.get(orgId) ?? [];
    for (const i of body.items) if (i.typeId && !types.some((t) => t.id === i.typeId && !t.removed)) return no(409, 'TYPE_NOT_OFFERED');
    if (this.month) {
      const { used, limit } = this.month;
      if (limit !== null && used >= limit) return no(409, 'MONTHLY_LIMIT', { used, limit, nextMonthStartsOn: NEXT_MONTH });
      this.month.used += 1;
    }
    const id = randomUUID();
    const view = {
      id, status: 'PENDING', ref: body.ref, sentBy: body.sentBy, business: body.business, language: body.language, recipient: body.recipient, dueOn: body.dueOn ?? null, linkExpiresAt: '2027-01-24T10:00:00.000Z',
      createdAt: '2026-11-06T09:00:00.000Z', sentAt: null, cancelledAt: null, declinedAt: null, declineReason: null, declineNote: null, version: 1, remindedAt: null, mailFailedAt: null,
      items: body.items.map((i: Loose) => ({ id: randomUUID(), kind: i.kind, documentType: i.documentType, ...(i.typeId ? { typeId: i.typeId, name: types.find((t) => t.id === i.typeId)!.name } : i.name ? { name: i.name } : {}), status: 'PENDING', submission: 0, rejectReason: null, problem: null, receivedAt: null, pages: 0 })),
    };
    this.requests.set(id, { orgId, view, files: new Map() });
    return yes(view, 201);
  }

  /** A change on Makhzan's side: one version up. */
  change(id: string, patch: Loose): Loose {
    const { view } = this.requests.get(id)!;
    return Object.assign(view, patch, { version: view.version + 1 });
  }

  /** The client sends document `index` (again). */
  upload(id: string, index = 0, bytes: Uint8Array = PDF, type = 'application/pdf'): Loose {
    const { view, files } = this.requests.get(id)!;
    const item = view.items[index];
    delete item.checking;
    Object.assign(item, { status: 'SUBMITTED', submission: item.submission + 1, receivedAt: '2026-11-06T09:30:00.000Z', pages: 1 });
    files.set(item.id, { bytes, type, submission: item.submission });
    return this.change(id, { status: view.items.every((i: Loose) => i.status === 'SUBMITTED') ? 'COMPLETED' : 'IN_PROGRESS' });
  }

  /** MUT-2687: document `index` is one to sign (MTB3A asks for them from MUT-2688). */
  toSign(id: string, index = 0): void {
    Object.assign(this.requests.get(id)!.view.items[index], { kind: 'SIGN', documentType: 'custom', name: 'Engagement letter' });
    this.change(id, {});
  }

  /** The client signs it: sealed once, with no count. */
  sign(id: string, index = 0, bytes: Uint8Array = PDF): Loose {
    const { view, files } = this.requests.get(id)!;
    const item = view.items[index];
    Object.assign(item, { status: 'SIGNED', submission: 1, receivedAt: '2026-11-06T09:30:00.000Z' });
    files.set(item.id, { bytes, type: 'application/pdf', submission: 1 });
    return this.change(id, { status: 'COMPLETED' });
  }

  /** The event Makhzan would send for the request as it is now. */
  event(id: string, type = 'document.sent', over: Loose = {}): Loose {
    const { orgId, view } = this.requests.get(id)!;
    return { id: randomUUID(), type, orgId, requestId: id, version: view.version, at: '2026-11-06T09:30:00.000Z', ...over };
  }
}

const yes = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const no = (status: number, code: string, extra: Loose = {}, headers: Record<string, string> = {}) => new Response(JSON.stringify({ error: { code, ...extra } }), { status, headers: { 'content-type': 'application/json', ...headers } });

export const sha256 = (bytes: Uint8Array): string => createHash('sha256').update(bytes).digest('hex');

/** A delivery as Makhzan makes it. */
export function delivery(event: unknown, at: Date, options: { secrets?: string[]; body?: string } = {}): RequestInit {
  const body = options.body ?? JSON.stringify(event);
  const t = Math.floor(at.getTime() / 1000);
  const signed = JSON.stringify(event);
  const signature = [`t=${t}`, ...(options.secrets ?? [HOOK_SECRET]).map((s) => `v1=${createHmac('sha256', s).update(`${t}.${signed}`).digest('hex')}`)].join(',');
  return { method: 'POST', body, headers: { 'content-type': 'application/json', 'makhzan-signature': signature, 'makhzan-event-id': (event as { id?: string }).id ?? randomUUID() } };
}
