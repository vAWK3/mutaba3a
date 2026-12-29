import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it, vi } from 'vitest';
import { createMakhzanClient, MakhzanRefused, MakhzanUnavailable, MAX_MAKHZAN_FILE_BYTES } from '../client.js';
import type { NewRequest } from '../contract.js';

/** MUT-2398: the client calls the configured address only, gives up in time, and its errors carry nothing Makhzan wrote. */
const ORG = randomUUID();
const ID = randomUUID();
const ITEM = randomUUID();
const KEY = 'mtb3a.not-a-real-key-for-tests';
const BY = { id: 'u-1', name: 'Hadi' };
const VIEW = { id: ID, status: 'PENDING', ref: { entityType: 'document_request', entityId: ORG }, version: 3, dueOn: null, items: [{ id: ITEM, kind: 'UPLOAD', documentType: 'id_card', status: 'PENDING' }], somethingNew: true };
const REQUEST: NewRequest = { ref: { entityType: 'document_request', entityId: ORG }, sentBy: BY, business: { name: 'Dar' }, language: 'ar', recipient: { name: 'Rami' }, items: [{ kind: 'UPLOAD', documentType: 'id_card' }] };

function client(answer: () => Response | Promise<Response>, over: { baseUrl?: string; timeoutMs?: number } = {}) {
  const fetch = vi.fn(async (_url: string | URL | Request, init?: RequestInit) => {
    const signal = init!.signal!;
    return Promise.race([Promise.resolve(answer()), new Promise<Response>((_, reject) => signal.addEventListener('abort', () => reject(signal.reason)))]);
  });
  return { fetch, api: createMakhzanClient({ baseUrl: 'https://api.makhzan.example.test', serviceKey: KEY, timeoutMs: 30, fileTimeoutMs: 30, ...over, fetch: fetch as unknown as typeof globalThis.fetch }) };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status });
const failure = async (work: Promise<unknown>) => work.then(() => expect.unreachable('should have failed'), (e: unknown) => e as Error);

describe('the Makhzan client (MUT-2398)', () => {
  it('sends the key, the Idempotency-Key and the request to the configured address, and follows no redirect', async () => {
    const { api, fetch } = client(() => json(VIEW, 201));
    expect(await api.createRequest(ORG, REQUEST, 'k-1')).toMatchObject({ id: ID, version: 3 });
    const [url, init] = fetch.mock.calls[0]!;
    expect(url).toBe(`https://api.makhzan.example.test/v1/orgs/${ORG}/requests`);
    expect(init).toMatchObject({ method: 'POST', redirect: 'manual', headers: { 'x-service-key': KEY, 'idempotency-key': 'k-1' } });
    expect(JSON.parse(init!.body as string)).toEqual(REQUEST);
  });

  it('never leaves the configured address: a path in it, or an id that is an address, reaches nothing else', async () => {
    const { api, fetch } = client(() => json(VIEW), { baseUrl: 'https://api.makhzan.example.test/elsewhere?x=1' });
    await api.getRequest(ORG, ID);
    expect(fetch.mock.calls[0]![0]).toBe(`https://api.makhzan.example.test/v1/orgs/${ORG}/requests/${ID}`);
    for (const bad of ['../../admin', '//evil.example.test', 'http://169.254.169.254/', `${ID}/../x`, '']) {
      expect(await failure(api.getRequest(ORG, bad))).toBeInstanceOf(MakhzanUnavailable);
      expect(await failure(api.file(bad, ID, ITEM))).toBeInstanceOf(MakhzanUnavailable);
      expect(await failure(api.sendBack(ORG, ID, bad, { by: BY, submission: 1, reason: 'x' }, 'k'))).toBeInstanceOf(MakhzanUnavailable);
    }
    expect(fetch).toHaveBeenCalledTimes(1);
  });

  it('a redirect, a wrong key, a server error, silence and an answer it cannot read are all "unavailable"', async () => {
    const cases: Array<[() => Response | Promise<Response>, string]> = [
      [() => new Response(null, { status: 302, headers: { location: 'http://169.254.169.254/' } }), 'status_302'],
      [() => json({ error: { code: 'UNAUTHENTICATED' } }, 401), 'status_401'],
      [() => json({ error: { code: 'INTERNAL' } }, 500), 'status_500'],
      [() => new Response('<html>404</html>', { status: 404 }), 'status_404'],
      [() => new Promise<Response>(() => {}), 'timeout'],
      [() => Promise.reject(new TypeError('fetch failed for Rami')), 'unreachable'],
      [() => json({ id: 'not an id' }), 'unexpected_answer'],
      [() => new Response('x'.repeat(1024 * 1024 + 1)), 'too_large'],
    ];
    for (const [answer, reason] of cases) {
      const err = await failure(client(answer).api.getRequest(ORG, ID));
      expect(err).toBeInstanceOf(MakhzanUnavailable);
      expect((err as MakhzanUnavailable).reason).toBe(reason);
    }
  });

  it('a refusal carries the code and the numbers a screen needs, never what else Makhzan wrote', async () => {
    const err = await failure(client(() => json({ error: { code: 'REMINDED', retryAfterSeconds: 90, message: 'Rami Khoury was reminded', name: 'Lease' } }, 409)).api.remind(ORG, ID, BY, 'k'));
    expect(err).toBeInstanceOf(MakhzanRefused);
    expect(err).toMatchObject({ status: 409, code: 'REMINDED', details: { retryAfterSeconds: 90 } });
    expect(JSON.stringify(err) + String(err)).not.toMatch(/Rami|Lease/);
  });

  it('reads the month, and gives a plan page only at the pages’ own address (MUT-2591)', async () => {
    const MONTH = { used: 12, limit: 20, nextMonthStartsOn: '2027-01-01', plan: 'basic' };
    const at = async (planUrl: unknown, pagesUrl?: string) => {
      const fetch = vi.fn(async () => json({ ...MONTH, planUrl }));
      return (await createMakhzanClient({ baseUrl: 'https://api.makhzan.example.test', serviceKey: KEY, ...(pagesUrl ? { pagesUrl } : {}), fetch: fetch as unknown as typeof globalThis.fetch }).usage(ORG)).planUrl;
    };
    const { api, fetch } = client(() => json(MONTH));
    expect(await api.usage(ORG)).toMatchObject({ used: 12, limit: 20, nextMonthStartsOn: '2027-01-01', planUrl: null });
    expect(fetch.mock.calls[0]![0]).toBe(`https://api.makhzan.example.test/v1/orgs/${ORG}/usage`);
    const PAGES = 'https://makhzan.example.test';
    expect(await at(`${PAGES}/app/o/1/plan`, PAGES)).toBe(`${PAGES}/app/o/1/plan`);
    expect(await at('https://api.makhzan.example.test/plan')).toBe('https://api.makhzan.example.test/plan');
    for (const bad of ['https://api.makhzan.example.test/plan', 'http://makhzan.example.test/plan', 'https://makhzan.example.test:8443/plan', 'javascript:alert(1)', '/plan', '', null, 7]) expect(await at(bad, PAGES)).toBeNull();
    expect(await failure(client(() => json({ ...MONTH, nextMonthStartsOn: 'soon' })).api.usage(ORG))).toMatchObject({ reason: 'unexpected_answer' });
    expect(await failure(client(() => json({ error: { code: 'NOT_FOUND' } }, 404)).api.usage(ORG))).toBeInstanceOf(MakhzanRefused);
  });

  it('a refusal for the month carries its numbers and the day, and drops a day that is not one (MUT-2591)', async () => {
    const refused = (extra: object) => failure(client(() => json({ error: { code: 'MONTHLY_LIMIT', ...extra } }, 409)).api.createRequest(ORG, REQUEST, 'k'));
    expect(await refused({ used: 5, limit: 5, nextMonthStartsOn: '2027-01-01' })).toMatchObject({ code: 'MONTHLY_LIMIT', details: { used: 5, limit: 5, nextMonthStartsOn: '2027-01-01' } });
    expect((await refused({ used: 0, limit: 0, nextMonthStartsOn: 'Rami' }) as MakhzanRefused).details).toEqual({ used: 0, limit: 0 });
  });

  it('takes a file up to its cap, and a sealed one only when its fingerprint holds', async () => {
    const bytes = new TextEncoder().encode('%PDF-1.4 sealed');
    const headers = { 'content-type': 'application/pdf; charset=binary', 'makhzan-submission': '2' };
    const good = await client(() => new Response(bytes, { headers: { ...headers, 'makhzan-sha256': createHash('sha256').update(bytes).digest('hex') } })).api.file(ORG, ID, ITEM);
    expect(good).toMatchObject({ mimeType: 'application/pdf', submission: 2 });
    expect(Buffer.from(good.bytes).equals(Buffer.from(bytes))).toBe(true);
    expect(await failure(client(() => new Response(bytes, { headers: { ...headers, 'makhzan-sha256': 'a'.repeat(64) } })).api.file(ORG, ID, ITEM))).toMatchObject({ reason: 'damaged_file' });
    const endless = () => new Response(new ReadableStream({ pull: (c) => c.enqueue(new Uint8Array(1024 * 1024)) }), { headers });
    expect(await failure(client(endless, { timeoutMs: 5_000 }).api.file(ORG, ID, ITEM))).toMatchObject({ name: 'MakhzanUnavailable' });
    expect(await failure(client(() => new Response(null, { headers: { ...headers, 'content-length': String(MAX_MAKHZAN_FILE_BYTES + 1) } })).api.file(ORG, ID, ITEM))).toMatchObject({ reason: 'too_large' });
  });

  it('an address for a person is https, or it is not shown', async () => {
    const link = (url: string) => client(() => json({ url, expiresAt: '2027-01-24T10:00:00.000Z', code: '123456' })).api.link(ORG, ID, BY, false);
    expect(await link('https://makhzan.example.test/r#x')).toMatchObject({ code: '123456' });
    expect(await failure(link('javascript:alert(1)'))).toBeInstanceOf(MakhzanUnavailable);
    const types = (manageUrl: string | null) => client(() => json({ types: [], manageUrl })).api.documentTypes(ORG);
    expect((await types('https://makhzan.example.test/app/o/1/document-types')).manageUrl).toContain('/document-types');
    for (const bad of ['javascript:alert(1)', 'http://makhzan.example.test/', null]) expect((await types(bad)).manageUrl).toBeNull();
  });

  it('confirming (MAKH-99): only a masked address and the ways come through; a mail that failed is not an outage', async () => {
    const refusal = async (body: unknown, status = 403) => (await failure(client(() => json({ error: body }, status)).api.confirmationCode(ORG, ID, BY))) as MakhzanRefused;
    expect((await refusal({ code: 'CONFIRM_FIRST', ways: ['code', 'passkey', 7, 'x'.repeat(200)], email: 'r•••@example.test' })).details).toEqual({ ways: ['code', 'passkey'], email: 'r•••@example.test' });
    expect((await refusal({ code: 'CONFIRM_FIRST', ways: ['code'], email: 'rami@example.test' })).details).toEqual({ ways: ['code'] });
    expect((await refusal({ code: 'CODE_WRONG', triesLeft: 0 })).details).toEqual({ triesLeft: 0 });
    const failed = await refusal({ code: 'MAIL_FAILED' }, 502);
    expect([failed.constructor, failed.code]).toEqual([MakhzanRefused, 'MAIL_FAILED']);
    expect(await refusal({ code: 'INTERNAL' }, 502)).toBeInstanceOf(MakhzanUnavailable);
    const { api, fetch } = client(() => json({ confirmed: true }));
    expect(await api.confirm(ORG, ID, { by: BY, code: '482913' })).toEqual({ confirmed: true });
    expect(fetch.mock.calls[0]![0]).toBe(`https://api.makhzan.example.test/v1/orgs/${ORG}/requests/${ID}/confirmation`);
    expect(JSON.parse(fetch.mock.calls[0]![1]!.body as string)).toEqual({ by: BY, code: '482913' });
    expect(await client(() => json({ confirmed: false, email: 'rami@example.test', minutes: 10 })).api.confirmationCode(ORG, ID, BY)).toEqual({ confirmed: false, email: null, minutes: 10 });
  });
});
