import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createMakhzanClient, MakhzanUnavailable, type MakhzanRefused } from '../client.js';
import { createPaperCopies, type PaperMeta } from '../paper-copies.js';

/** MUT-2496: the kept-files calls (Makhzan's contract 1.2), beside the requests' client and under the same rules. */
const ORG = randomUUID();
const PAPER = randomUUID();
const KEY = 'mtb3a.not-a-real-key-for-tests';
const BYTES = new TextEncoder().encode('%PDF-1.4 made up');
const SHA = createHash('sha256').update(BYTES).digest('hex');
const NAME = 'Zanzibar tenancy contract';
const META: PaperMeta = { revision: 2, sha256: SHA, kind: 'custom_0123456789ab', name: NAME, issuedOn: '2026-01-10', expiresOn: null, state: 'current' };
const KEPT = { fileId: PAPER, revision: 2, category: 'business_paper', kind: 'custom_0123456789ab', name: NAME, state: 'current', issuedOn: '2026-01-10', sha256: SHA, size: 16, type: 'application/pdf', scan: 'clean' };

function copies(answer: () => Response) {
  const fetch = vi.fn<typeof globalThis.fetch>(async () => answer());
  const config = { baseUrl: 'https://api.makhzan.example.test', serviceKey: KEY, timeoutMs: 30, fileTimeoutMs: 30, fetch };
  return { fetch, api: createPaperCopies(config), requests: createMakhzanClient(config) };
}
const json = (body: unknown, status = 200, headers: Record<string, string> = {}) => new Response(JSON.stringify(body), { status, headers });
const refused = (status: number, error: Record<string, unknown>, headers?: Record<string, string>) => () => json({ error }, status, headers);
const failure = async (work: Promise<unknown>) => work.then(() => expect.unreachable('should have failed'), (e: unknown) => e as Error);

describe('kept papers at Makhzan (MUT-2496)', () => {
  it('puts a paper under its own id, with the bytes or without, and names no file', async () => {
    const { api, fetch } = copies(() => json(KEPT));
    expect(await api.put(ORG, PAPER, META, BYTES)).toEqual({ fileId: PAPER, revision: 2, kind: 'custom_0123456789ab', state: 'current', issuedOn: '2026-01-10', expiresOn: null, sha256: SHA, scan: 'clean' });
    const [url, init] = fetch.mock.calls[0]!;
    expect([url, init!.method]).toEqual([`https://api.makhzan.example.test/v1/orgs/${ORG}/files/${PAPER}`, 'PUT']);
    expect(init!.headers).toEqual({ 'x-service-key': KEY });
    const form = init!.body as FormData;
    // No date is no field, and there is no person on a business paper.
    expect(JSON.parse(form.get('meta') as string)).toEqual({ revision: 2, sha256: SHA, category: 'business_paper', kind: 'custom_0123456789ab', name: NAME, issuedOn: '2026-01-10', state: 'current' });
    expect((form.get('file') as File).name).toBe('file');
    expect(new Uint8Array(await (form.get('file') as File).arrayBuffer())).toEqual(BYTES);
    await api.put(ORG, PAPER, { ...META, name: null }, null);
    const second = fetch.mock.calls[1]![1]!.body as FormData;
    expect([second.has('file'), JSON.parse(second.get('meta') as string).name]).toEqual([false, undefined]);
  });

  it('erases one paper, a whole business, and lists page by page', async () => {
    const { api, fetch } = copies(() => json({ erased: 1 }));
    await api.erase(ORG, PAPER);
    await api.eraseAll(ORG);
    expect(fetch.mock.calls.map(([url, init]) => [new URL(String(url)).pathname, init!.method, init!.body ?? null])).toEqual([
      [`/v1/orgs/${ORG}/files/${PAPER}`, 'DELETE', null],
      [`/v1/orgs/${ORG}/files/erase`, 'POST', '{"all":true}'],
    ]);
    const pages = [json({ files: [KEPT], next: 'a/b=' }), json({ files: [], next: null })];
    const list = copies(() => pages.shift()!);
    expect(await list.api.list(ORG, null)).toMatchObject({ files: [{ fileId: PAPER, sha256: SHA }], next: 'a/b=' });
    await list.api.list(ORG, 'a/b=');
    expect(list.fetch.mock.calls.map(([url]) => new URL(String(url)).search)).toEqual(['', '?cursor=a%2Fb%3D']);
  });

  it('says how long to wait and that a business is not enabled, and never what Makhzan wrote', async () => {
    const wait = await failure(copies(refused(429, { code: 'RATE_LIMITED', message: NAME }, { 'retry-after': '40' })).api.put(ORG, PAPER, META, BYTES));
    expect(wait).toMatchObject({ code: 'RATE_LIMITED', details: { retryAfterSeconds: 40 } });
    const off = await failure(copies(refused(403, { code: 'FORBIDDEN', reason: 'NOT_ENABLED', message: NAME })).api.put(ORG, PAPER, META, BYTES));
    expect(off).toMatchObject({ status: 403, code: 'FORBIDDEN', details: { reason: 'NOT_ENABLED' } });
    const other = await failure(copies(refused(403, { code: 'FORBIDDEN', reason: NAME })).api.put(ORG, PAPER, META, BYTES));
    expect((other as MakhzanRefused).details).toEqual({});
    for (const e of [wait, off, other]) expect(`${e.message}${JSON.stringify(e)}${e.stack}`).not.toContain('Zanzibar');
  });

  it('takes an answer that is not a kept file as no answer, and an id that is not one is never called', async () => {
    expect(await failure(copies(() => json({ ok: true })).api.put(ORG, PAPER, META, BYTES))).toBeInstanceOf(MakhzanUnavailable);
    expect(await failure(copies(() => json('no', 500)).api.eraseAll(ORG))).toBeInstanceOf(MakhzanUnavailable);
    const { api, fetch } = copies(() => json(KEPT));
    for (const work of [() => api.erase(ORG, '../x'), () => api.eraseAll('x'), () => api.list('x', null)]) expect(await failure(work())).toBeInstanceOf(MakhzanUnavailable);
    expect(fetch).not.toHaveBeenCalled();
  });

  it('erases a request for the deleted business that asked', async () => {
    const { requests, fetch } = copies(() => json({ ok: true }));
    await requests.eraseRequest(ORG, PAPER, { id: ORG, name: 'MTB3A' });
    expect([String(fetch.mock.calls[0]![0]), fetch.mock.calls[0]![1]!.body]).toEqual([`https://api.makhzan.example.test/v1/orgs/${ORG}/requests/${PAPER}/erase`, JSON.stringify({ erasedBy: { id: ORG, name: 'MTB3A' } })]);
  });
});
