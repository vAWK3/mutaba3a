import { Hono } from 'hono';
import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { DEFAULT_JSON_BODY_BYTES, jsonBodyCap, jsonBodyCapFor } from '../json-body-cap.js';

/** MUT-2241 (epic MUT-2232): a JSON body is at most 1 MiB, with listed overrides. */
function app() {
  const a = new Hono();
  a.onError((err, c) => (err instanceof ApiError ? c.json(err.toEnvelope('req'), err.status) : c.json({}, 500)));
  a.use('*', jsonBodyCap());
  a.all('*', async (c) => c.text(`read ${(await c.req.text()).length}`));
  return a;
}
const send = (path: string, body: string | Uint8Array, type: string, method = 'POST') =>
  app().request(`http://x.invalid${path}`, { method, headers: { 'content-type': type }, body });
const json = (n: number) => JSON.stringify({ pad: 'a'.repeat(n) });

describe('jsonBodyCap', () => {
  it('lets a JSON body under the cap through', async () => {
    expect((await send('/v1/x', json(1000), 'application/json')).status).toBe(200);
  });

  it('answers 413 PAYLOAD_TOO_LARGE to a JSON body over the cap', async () => {
    const res = await send('/v1/x', json(DEFAULT_JSON_BODY_BYTES + 1), 'application/json; charset=utf-8');
    expect(res.status).toBe(413);
    expect(((await res.json()) as { error: { code: string } }).error.code).toBe('PAYLOAD_TOO_LARGE');
  });

  it('caps application/vnd.api+json too', async () => {
    expect((await send('/v1/x', json(DEFAULT_JSON_BODY_BYTES + 1), 'application/merge-patch+json', 'PATCH')).status).toBe(413);
  });

  it('counts a chunked body that declares no length', async () => {
    const big = new TextEncoder().encode(json(DEFAULT_JSON_BODY_BYTES + 1));
    const stream = new ReadableStream({ start(ctl) { ctl.enqueue(big); ctl.close(); } });
    const res = await app().request('http://x.invalid/v1/x', { method: 'POST', headers: { 'content-type': 'application/json' }, body: stream, duplex: 'half' } as RequestInit);
    expect(res.status).toBe(413);
  });

  it('leaves non-JSON bodies to their own routes', async () => {
    const big = new Uint8Array(DEFAULT_JSON_BODY_BYTES + 10).fill(97);
    expect((await send('/v1/uploads', big, 'application/pdf')).status).toBe(200);
    expect((await send('/v1/email/inbound', big, 'message/rfc822')).status).toBe(200);
  });

  it('does not touch GET', async () => {
    expect((await app().request('http://x.invalid/v1/x', { headers: { 'content-type': 'application/json' } })).status).toBe(200);
  });

  it('allows the statement choices route 2 MiB, no other', async () => {
    const path = '/v1/bank-statements/reads/abc/choices';
    expect(jsonBodyCapFor('PUT', path)).toBe(2 * 1024 * 1024);
    expect(jsonBodyCapFor('POST', path)).toBe(DEFAULT_JSON_BODY_BYTES);
    expect((await send(path, json(DEFAULT_JSON_BODY_BYTES + 100), 'application/json', 'PUT')).status).toBe(200);
    expect((await send(path, json(2 * 1024 * 1024 + 1), 'application/json', 'PUT')).status).toBe(413);
  });
});
