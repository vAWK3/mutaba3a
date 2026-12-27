import { createHmac } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { eventSender } from '../events.js';
import type { QueuedEvent } from '../store.js';

const NOW = new Date('2027-01-04T10:00:00Z');
const SECRET = 'events-secret-for-tests';
const event = (id: string, orgId = 'o1', tries = 0) => ({ id, type: 'entitlements.changed', orgId, version: 2, at: NOW.toISOString(), tries }) as QueuedEvent;

function sender(events: QueuedEvent[], statusOf: (body: { id: string }) => number, now = () => NOW) {
  const sent: string[] = [], failed: [string, Date][] = [], seen: { url: string; headers: Record<string, string>; body: string }[] = [], logs: unknown[] = [];
  const run = eventSender({
    store: { unsentEvents: async () => events, eventSent: async (id) => { sent.push(id); }, eventFailed: async (id, next) => { failed.push([id, next]); } },
    url: 'https://billing.example.test', secret: SECRET, now, logger: { warn: (...a: unknown[]) => { logs.push(a); } } as never,
    fetch: (async (url: URL, init: RequestInit) => {
      seen.push({ url: String(url), headers: init.headers as Record<string, string>, body: init.body as string });
      const status = statusOf(JSON.parse(init.body as string) as { id: string });
      if (!status) throw new Error('refused');
      return new Response(null, { status });
    }) as typeof fetch,
  });
  return { run, sent, failed, seen, logs };
}

describe('telling the billing service', () => {
  it('signs the exact body with the time, and never sends its own bookkeeping', async () => {
    const s = sender([event('e1')], () => 204);
    expect(await s.run()).toEqual({ sent: 1, failed: 0 });
    const [r] = s.seen;
    expect(r!.url).toBe('https://billing.example.test/internal/engine-events');
    expect(r!.headers['x-engine-signature']).toBe(createHmac('sha256', SECRET).update(`${NOW.getTime() / 1000}.${r!.body}`).digest('hex'));
    expect(JSON.parse(r!.body)).not.toHaveProperty('tries');
  });
  it('an event refused is sent again later and later, and the others go on', async () => {
    const s = sender([event('e1', 'o1', 3), event('e2', 'o2')], ({ id }) => (id === 'e1' ? 422 : 204));
    expect(await s.run()).toEqual({ sent: 1, failed: 1 });
    expect(s.failed).toEqual([['e1', new Date(NOW.getTime() + 8 * 60_000)]]);
    expect(s.sent).toEqual(['e2']);
  });
  it.each([0, 503])('stops at the first when the service is down (%i)', async (status) => {
    const s = sender([event('e1'), event('e2')], () => status);
    expect(await s.run()).toEqual({ sent: 0, failed: 1 });
    expect(s.seen).toHaveLength(1);
    expect(JSON.stringify(s.logs)).not.toContain(SECRET);
  });
  it('begins no event after a minute: a slow service must not hold the job, and the rest wait for the next round', async () => {
    let at = NOW.getTime();
    const s = sender([event('e1'), event('e2'), event('e3'), event('e4'), event('e5'), event('e6')], () => { at += 14_000; return 204; }, () => new Date(at));
    expect(await s.run()).toEqual({ sent: 5, failed: 0 });
    expect(s.failed).toEqual([]);
  });
});
