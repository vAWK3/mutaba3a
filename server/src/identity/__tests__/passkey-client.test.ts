import { describe, expect, it } from 'vitest';
import { createPasskeyServiceClient, PASSKEY_DOOR_TTL_MS } from '../passkey-client.js';

/** BAR-77: the passkey service client. Every failure is "unknown", never an exception. */
function fake(replies: Array<{ status: number; body?: unknown } | 'throw'>) {
  const calls: Array<{ url: string; headers: Record<string, string> }> = [];
  let clock = 1_000_000;
  const fetch = (async (url: URL, init: RequestInit) => {
    calls.push({ url: url.toString(), headers: (init.headers ?? {}) as Record<string, string> });
    const r = replies.shift() ?? 'throw';
    if (r === 'throw') throw new Error('down');
    return new Response(JSON.stringify(r.body ?? {}), { status: r.status });
  }) as typeof globalThis.fetch;
  const client = createPasskeyServiceClient({ baseUrl: 'https://passkey.test', app: 'mtb3a', secret: 's'.repeat(24), fetch, now: () => clock });
  return { client, calls, tick: (ms: number) => void (clock += ms) };
}

describe('count', () => {
  it('asks by uid with the service key', async () => {
    const t = fake([{ status: 200, body: { count: 2, passkeys: [] } }]);
    expect(await t.client.count('uid/1')).toBe(2);
    expect(t.calls[0]).toEqual({ url: 'https://passkey.test/v1/people/uid%2F1/passkeys/count', headers: { 'x-service-key': `mtb3a.${'s'.repeat(24)}` } });
  });
  it('is null (unknown) on an error status, a network failure or a malformed answer', async () => {
    const t = fake([{ status: 401 }, 'throw', { status: 200, body: { count: 'two' } }, { status: 200, body: { count: -1 } }]);
    expect(await t.client.count('u')).toBeNull();
    expect(await t.client.count('u')).toBeNull();
    expect(await t.client.count('u')).toBeNull();
    expect(await t.client.count('u')).toBeNull();
  });
});

describe('door', () => {
  it('reads the config and keeps it 60 s', async () => {
    const t = fake([{ status: 200, body: { passkeyDoor: false } }, { status: 200, body: { passkeyDoor: true } }]);
    expect(await t.client.door()).toBe(false);
    t.tick(PASSKEY_DOOR_TTL_MS - 1);
    expect(await t.client.door()).toBe(false);
    expect(t.calls).toHaveLength(1);
    t.tick(2);
    expect(await t.client.door()).toBe(true);
    expect(t.calls).toHaveLength(2);
  });
  it('stays on when the service cannot be read, and keeps the last known answer through an outage', async () => {
    const first = fake(['throw']);
    expect(await first.client.door()).toBe(true);
    const t = fake([{ status: 200, body: { passkeyDoor: false } }, 'throw']);
    expect(await t.client.door()).toBe(false);
    t.tick(PASSKEY_DOOR_TTL_MS + 1);
    expect(await t.client.door()).toBe(false);
  });
});
