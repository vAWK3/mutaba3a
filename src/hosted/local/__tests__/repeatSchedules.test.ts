import { describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../../../../server/src/repositories/memory.js';
import { createLocalApp } from '../createLocalApp.js';
import { mintLocalSession } from '../mintLocalSession.js';

/**
 * MUT-2008 (ADR-657): the repeat routes ride the issuing routes (PORTAL_ROUTES), so signed out they answer as issuing's
 * dark features do: REPEAT_DOCUMENTS is never on in local mode, so every repeat route is 404 and To issue lists no REPEAT
 * item. Like issued documents, schedules are not part of the local snapshot.
 */
// eslint-disable-next-line @typescript-eslint/no-explicit-any
type Loose = any;

describe('MUT-2008 signed out (local mode)', () => {
  it('the repeat routes are dark and To issue carries no REPEAT item', async () => {
    const store = new MemoryLedgerStore();
    const now = () => new Date('2026-12-18T09:00:00.000Z');
    const { token } = await mintLocalSession(store, now, 'ar');
    const app = createLocalApp({ store, now });
    let profile: Record<string, string> = {};
    let key = 0;
    const call = (path: string, init: { method?: string; body?: unknown } = {}) =>
      app.fetch(
        new Request(`http://local${path}`, {
          method: init.method ?? 'GET',
          headers: { Authorization: `Bearer ${token}`, ...profile, 'Content-Type': 'application/json', ...(init.method === 'POST' ? { 'Idempotency-Key': `repeat-${++key}` } : {}) },
          ...(init.body === undefined ? {} : { body: JSON.stringify(init.body) }),
        }),
      );
    const me = (await (await call('/v1/me')).json()) as Loose;
    await store.features.grant({ userId: me.user.id, feature: 'invoicing', grantedBy: 'test', at: now(), audit: [] });
    profile = { 'X-Mutaba3a-Profile': me.profiles.find((p: { type: string | null }) => p.type === 'PERSONAL').id };
    const shop = (await (await call('/v1/profiles', { method: 'POST', body: { name: 'Studio', type: 'BUSINESS', defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' } })).json()) as Loose;
    profile = { 'X-Mutaba3a-Profile': shop.id };
    expect((await call('/v1/repeat-schedules')).status).toBe(404);
    expect((await call('/v1/repeat-schedules', { method: 'POST', body: { fromDocumentId: '00000000-0000-4000-8000-000000000000', interval: 1, day: 1, firstDate: '2026-12-18', end: { kind: 'none' } } })).status).toBe(404);
    const due = await call('/v1/documents-due');
    if (due.status === 200) {
      const body = (await due.json()) as Loose;
      expect(body.groups.flatMap((g: Loose) => g.items).filter((i: Loose) => i.origin === 'REPEAT')).toEqual([]);
    }
  });
});
