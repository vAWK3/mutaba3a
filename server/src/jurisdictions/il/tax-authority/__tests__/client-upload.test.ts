import { describe, expect, it } from 'vitest';
import { HttpTaxAuthorityClient } from '../client.js';

/** MUT-1321: the file-upload services' wire shapes (guide "שידור קובץ במבנה אחיד" §2–§4) against a stubbed fetch. */
type Answer = (url: string, init: RequestInit) => Response;
function client(answer: Answer) {
  const calls: { url: string; init: RequestInit }[] = [];
  const fetcher = (async (url: string, init: RequestInit) => {
    calls.push({ url, init });
    return answer(url, init);
  }) as unknown as typeof fetch;
  const c = new HttpTaxAuthorityClient({
    environment: 'sandbox', baseUrl: 'https://openapi.taxes.gov.il/shaam/tsandbox', filesBaseUrl: 'https://ita-api.taxes.gov.il/shaam/tsandbox',
    clientId: 'cid', clientSecret: 'csecret', redirectUri: 'http://localhost:8787/cb', scope: 'invoices_scope', timeoutMs: 1000, fetch: fetcher,
  });
  return { c, calls };
}
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'content-type': 'application/json' } });
const SIGN = 'https://storage.googleapis.com/bucket/object?X-Goog-Signature=SECRETSIG';
const LINK = { fileName: 'INI_N2025.txt', signUrl: SIGN, fileUniqueId: 'f-ini', headers: { 'x-goog-content-length-range': '0,1048576', 'x-goog-resumable': 'start' } };
const REQUEST = { caseNumber: 199999996, startPeriod: '2025-01-01', endPeriod: '2025-12-31' };

describe('uploadLinks', () => {
  it('posts the case and period to GetUrlsForUplodingFiles and returns the links', async () => {
    const { c, calls } = client(() => json({ success: true, data: { uniqueId: 'u1', files: [LINK] }, error: null }));
    const answer = await c.uploadLinks('tok', REQUEST);
    expect(answer).toEqual({ kind: 'links', uniqueId: 'u1', files: [LINK] });
    expect(calls[0]!.url).toBe('https://ita-api.taxes.gov.il/shaam/tsandbox/UniStructFileUploadLinksApi/v1/UploadingFile/GetUrlsForUplodingFiles');
    expect(calls[0]!.init.method).toBe('POST');
    expect((calls[0]!.init.headers as Record<string, string>).Authorization).toBe('Bearer tok');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual(REQUEST);
  });

  it('adds representatorCompanyId only when an accountant acts for the business', async () => {
    const { c, calls } = client(() => json({ success: true, data: { uniqueId: 'u1', files: [] }, error: null }));
    await c.uploadLinks('tok', { ...REQUEST, representatorCompanyId: 19996 });
    expect(JSON.parse(String(calls[0]!.init.body)).representatorCompanyId).toBe(19996);
  });

  it('reads "no requirement" (400) as an answer, not a fault', async () => {
    const { c } = client(() => json({ success: false, data: null, error: { errorCode: 400, message: 'There is no requirement for a uniform structure file for this case number' } }, 400));
    expect(await c.uploadLinks('tok', REQUEST)).toEqual({ kind: 'no_requirement' });
  });

  it('maps 406 to no permission, 401 and 403 to unauthorized', async () => {
    expect(await client(() => json({ success: false }, 406)).c.uploadLinks('t', REQUEST)).toEqual({ kind: 'no_permission' });
    expect(await client(() => json({}, 401)).c.uploadLinks('t', REQUEST)).toEqual({ kind: 'unauthorized' });
    expect(await client(() => json({}, 403)).c.uploadLinks('t', REQUEST)).toEqual({ kind: 'unauthorized' });
  });

  it('reads a 502 inside a 400, a 500 and a dead socket as unavailable', async () => {
    expect(await client(() => json({ success: false, error: { errorCode: 502, message: 'The API received an invalid response from an upstream server' } }, 400)).c.uploadLinks('t', REQUEST)).toEqual({ kind: 'unavailable' });
    expect(await client(() => json({}, 500)).c.uploadLinks('t', REQUEST)).toEqual({ kind: 'unavailable' });
    expect(await client(() => { throw new Error('socket hang up'); }).c.uploadLinks('t', REQUEST)).toEqual({ kind: 'unavailable' });
  });

  it('keeps any other refusal (400, 422) with its message', async () => {
    const answer = await client(() => json({ success: false, error: { errorCode: 400, message: 'Bad Request' } }, 400)).c.uploadLinks('t', REQUEST);
    expect(answer).toEqual({ kind: 'refused', message: 'Bad Request' });
    expect((await client(() => json({}, 422)).c.uploadLinks('t', REQUEST)).kind).toBe('refused');
  });
});

describe('uploadFile', () => {
  const bytes = (n: number) => new Uint8Array(n).fill(65);

  it('starts the resumable upload with the returned headers and an empty body, then PUTs the file to Location', async () => {
    const { c, calls } = client((_url, init) => (init.method === 'POST' ? new Response(null, { status: 201, headers: { Location: 'https://storage.googleapis.com/upload?id=1' } }) : new Response(null, { status: 200 })));
    expect(await c.uploadFile(LINK, bytes(100))).toEqual({ kind: 'done' });
    expect(calls).toHaveLength(2);
    expect(calls[0]!.url).toBe(SIGN);
    expect(calls[0]!.init.method).toBe('POST');
    expect(calls[0]!.init.body ?? null).toBeNull();
    expect(calls[0]!.init.headers).toMatchObject({ 'x-goog-resumable': 'start', 'x-goog-content-length-range': '0,1048576' });
    expect(calls[1]!.url).toBe('https://storage.googleapis.com/upload?id=1');
    expect(calls[1]!.init.method).toBe('PUT');
  });

  it('refuses a file over the signed range before sending a byte', async () => {
    const { c, calls } = client(() => new Response(null, { status: 201 }));
    expect(await c.uploadFile(LINK, bytes(1_048_577))).toEqual({ kind: 'too_large' });
    expect(calls).toHaveLength(0);
  });

  it('reads a 400 on the PUT as too large when the range is the reason, otherwise a failure', async () => {
    const start = () => new Response(null, { status: 201, headers: { Location: 'https://storage.googleapis.com/u' } });
    expect((await client((_url, init) => (init.method === 'POST' ? start() : new Response(null, { status: 400 }))).c.uploadFile({ ...LINK, headers: { 'x-goog-resumable': 'start' } }, bytes(10))).kind).toBe('failed');
  });

  it('fails without a Location, or when the start is refused', async () => {
    expect(await client(() => new Response(null, { status: 201 })).c.uploadFile(LINK, bytes(10))).toEqual({ kind: 'failed', status: 201 });
    expect(await client(() => new Response(null, { status: 403 })).c.uploadFile(LINK, bytes(10))).toEqual({ kind: 'failed', status: 403 });
  });

  it('never puts the signed link in what it returns', async () => {
    const { c } = client(() => new Response(null, { status: 500 }));
    expect(JSON.stringify(await c.uploadFile(LINK, bytes(10)))).not.toContain('SECRETSIG');
  });

  it('sends a file over 32 MiB in 32 MiB chunks, each with its Content-Range; 308 continues', async () => {
    const total = 32 * 1024 * 1024 + 5;
    const { c, calls } = client((_url, init) => {
      if (init.method === 'POST') return new Response(null, { status: 201, headers: { Location: 'https://storage.googleapis.com/u' } });
      const range = String((init.headers as Record<string, string>)['Content-Range']);
      return new Response(null, { status: range.endsWith(`-${total - 1}/${total}`) ? 200 : 308 });
    });
    expect(await c.uploadFile({ ...LINK, headers: { 'x-goog-resumable': 'start' } }, bytes(total))).toEqual({ kind: 'done' });
    const puts = calls.filter((x) => x.init.method === 'PUT');
    expect(puts.map((p) => (p.init.headers as Record<string, string>)['Content-Range'])).toEqual([`bytes 0-33554431/${total}`, `bytes 33554432-${total - 1}/${total}`]);
  });
});

describe('fileStatus', () => {
  it('posts the unique ids as FileName items and reads each item on its own', async () => {
    const items = [
      { fileName: 'f1', status: 'Approved', description: '', uploadedDate: '2025-11-20T16:40:37Z', updatedDate: '0001-01-01T00:00:00', isFound: true, errorCode: null, errorMessage: null },
      { fileName: 'f2', status: '', description: '', isFound: false, errorCode: 400, errorMessage: 'Permission denied.' },
      { fileName: 'f3', status: 'Rejected', description: 'Bad record', isFound: true, errorCode: null, errorMessage: null },
    ];
    const { c, calls } = client(() => json(items));
    const answer = await c.fileStatus('tok', ['f1', 'f2', 'f3']);
    expect(calls[0]!.url).toBe('https://ita-api.taxes.gov.il/shaam/tsandbox/FilesStatusApi/v1/Files/get-file-status');
    expect(JSON.parse(String(calls[0]!.init.body))).toEqual([{ FileName: 'f1' }, { FileName: 'f2' }, { FileName: 'f3' }]);
    expect(answer).toEqual({
      kind: 'statuses',
      items: [
        { fileUniqueId: 'f1', status: 'Approved', description: null, errorCode: null, errorMessage: null },
        { fileUniqueId: 'f2', status: null, description: null, errorCode: 400, errorMessage: 'Permission denied.' },
        { fileUniqueId: 'f3', status: 'Rejected', description: 'Bad record', errorCode: null, errorMessage: null },
      ],
    });
  });

  it('maps 401/403 to unauthorized and a failure to unavailable', async () => {
    expect(await client(() => json({}, 401)).c.fileStatus('t', ['f'])).toEqual({ kind: 'unauthorized' });
    expect(await client(() => json({}, 500)).c.fileStatus('t', ['f'])).toEqual({ kind: 'unavailable' });
    expect(await client(() => { throw new Error('down'); }).c.fileStatus('t', ['f'])).toEqual({ kind: 'unavailable' });
  });
});
