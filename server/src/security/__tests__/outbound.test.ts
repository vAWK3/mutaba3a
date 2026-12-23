import { EventEmitter } from 'node:events';
import { describe, expect, it } from 'vitest';
import { isPublicHttpsUrl, postToPublicHost, type OutboundOptions } from '../outbound.js';

/** MUT-1783: the guard on a POST to an address somebody else chose. No network: node's lookup and request are doubles. */
type Lookup = (host: string, options: unknown, cb: (err: Error | null, address?: unknown) => void) => void;

/** A request that resolves the name through the guard, as a socket does, then answers `status`. */
function double(resolved: string[], status: number, headers: Record<string, string> = {}) {
  const seen: Array<{ options: Record<string, unknown>; body: string; destroyed: boolean }> = [];
  const requestFn = ((url: URL, options: { lookup: Lookup }, onResponse: (res: unknown) => void) => {
    const entry = { options: options as unknown as Record<string, unknown>, body: '', destroyed: false };
    seen.push(entry);
    const req = Object.assign(new EventEmitter(), {
      destroy: () => void (entry.destroyed = true),
      end: (body: string) => {
        entry.body = body;
        options.lookup(url.hostname, { all: true }, (err) => {
          if (err) return void req.emit('error', err);
          if (status > 0) onResponse({ statusCode: status, headers, resume: () => undefined });
        });
      },
    });
    return req;
  }) as never;
  const lookupFn = ((_host: string, _o: unknown, cb: (err: null, a: unknown) => void) => cb(null, resolved.map((address) => ({ address, family: address.includes(':') ? 6 : 4 })))) as never;
  return { seen, options: { requestFn, lookupFn } satisfies OutboundOptions };
}
const post = (d: ReturnType<typeof double>, url = 'https://hooks.example.com/x', timeout = 1000) => postToPublicHost(url, '{"a":"é"}', { 'x-a': '1' }, timeout, d.options);

describe('postToPublicHost', () => {
  it('posts the body and answers the status', async () => {
    const d = double(['93.184.216.34'], 204);
    expect(await post(d)).toEqual({ ok: true, status: 204 });
    expect(d.seen[0]).toMatchObject({ body: '{"a":"é"}', options: { method: 'POST', headers: { 'x-a': '1', 'content-length': 10 } } });
  });

  it('never connects to an address that is not public, however the name resolves at send time', async () => {
    for (const address of ['127.0.0.1', '10.1.2.3', '169.254.169.254', '192.168.1.1', '172.16.0.1', '::1', 'fe80::1', 'fd00::1', '::ffff:127.0.0.1']) expect(await post(double([address], 200)), address).toEqual({ ok: false, status: null, reason: 'private_address' });
  });

  it('refuses an address literal and a non-https URL before any request', async () => {
    const d = double(['93.184.216.34'], 200);
    for (const url of ['https://169.254.169.254/latest', 'http://hooks.example.com/', 'https://[::1]/', 'nonsense']) {
      expect((await post(d, url)).ok).toBe(false);
      expect(isPublicHttpsUrl(url)).toBe(false);
    }
    expect(d.seen).toEqual([]);
  });

  it('follows no redirect', async () => {
    const d = double(['93.184.216.34'], 302, { location: 'https://169.254.169.254/' });
    expect(await post(d)).toEqual({ ok: false, status: 302, reason: 'redirect_not_allowed' });
    expect(d.seen).toHaveLength(1);
  });

  it('gives up at the timeout, and ends the request', async () => {
    const d = double(['93.184.216.34'], 0);
    expect(await post(d, undefined, 10)).toEqual({ ok: false, status: null, reason: 'timeout' });
    expect(d.seen[0]!.destroyed).toBe(true);
  });
});
