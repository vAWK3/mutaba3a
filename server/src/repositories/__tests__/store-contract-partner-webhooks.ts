import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { LedgerStore } from '../ports.js';

/** MUT-1783: the partner outbox as it is sent, one contract for memory and Postgres. */
export function describePartnerWebhooksContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  describe(`${name} partner webhooks`, () => {
    const at = new Date('2026-12-23T10:00:00Z');
    const plus = (ms: number) => new Date(at.getTime() + ms);
    async function world(store: LedgerStore, provider: 'MTHOOL' | 'SONDOK' = 'MTHOOL') {
      const org = await store.organizations.create({ name: 'Firm', slug: `wh-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
      const integration = await store.integrations.connect({ organizationId: org.id, provider, externalTenantId: randomUUID(), displayName: 'x', connectedByApiKeyId: null, at });
      return { id: org.id, integrationId: integration.id };
    }
    const register = (store: LedgerStore, integrationId: string, secret = 'sealed-1') => store.partnerEvents.registerWebhook({ integrationId, url: 'https://a.example/x', secret, previousUntil: plus(1000), at, audit: [{ actorType: 'ADMIN', actorId: null, action: 'integration.webhook_registered', entityType: 'integration', entityId: integrationId, requestId: null }] });
    const change = (store: LedgerStore, organizationId: string, digest: string) => store.entitlements.observe({ organizationId, digest: digest.repeat(64), at });
    const claim = (store: LedgerStore, organizationId: string, when = at, limit = 10) => store.partnerEvents.claimDue({ at: when, leaseUntil: new Date(when.getTime() + 1000), limit, organizationId });

    it('queues an event only where an address is registered, with the version, and audits the registration', async () => {
      const store = await makeStore();
      const w = await world(store);
      await change(store, w.id, 'a');
      expect(await claim(store, w.id)).toEqual([]);
      expect(await register(store, w.integrationId)).toEqual({ kind: 'registered', replaced: false });
      await change(store, w.id, 'b');
      const due = await claim(store, w.id);
      expect(due).toMatchObject([{ type: 'entitlements.changed', version: 2, organizationId: w.id, integrationId: w.integrationId, attempts: 1, webhookUrl: 'https://a.example/x', webhookSecret: 'sealed-1', webhookPreviousSecret: null }]);
      expect((await store.audit.listByOrganization(w.id, 5)).map((e) => e.action)).toEqual(['integration.webhook_registered']);
      expect(await register(store, w.integrationId, 'sealed-2')).toEqual({ kind: 'registered', replaced: true });
      expect(await register(store, randomUUID())).toEqual({ kind: 'not_found' });
      expect((await claim(store, w.id, plus(1000)))[0]).toMatchObject({ attempts: 2, webhookSecret: 'sealed-2', webhookPreviousSecret: 'sealed-1' });
    });

    it('gives an event to one run at a time, back when its lease ends, and never after it was delivered', async () => {
      const store = await makeStore();
      const w = await world(store);
      await register(store, w.integrationId);
      for (const digest of ['a', 'b', 'c']) await change(store, w.id, digest);
      const [x, y] = await Promise.all([claim(store, w.id), claim(store, w.id)]);
      expect([...x, ...y].map((e) => e.version).sort()).toEqual([1, 2, 3]);
      expect(await claim(store, w.id, plus(999))).toEqual([]);
      const again = await claim(store, w.id, plus(1000), 1);
      expect(again).toHaveLength(1);
      await store.partnerEvents.pushed({ seq: again[0]!.seq, at: plus(1001), status: 200 });
      expect((await claim(store, w.id, plus(5000))).map((e) => e.seq)).not.toContain(again[0]!.seq);
      const feed = await store.partnerEvents.feed('MTHOOL', { afterSeq: again[0]!.seq - 1, limit: 1, at: plus(9000) });
      expect(feed[0]).toMatchObject({ seq: again[0]!.seq, deliveredAt: plus(1001) });
    });

    it('waits, gives up, and is queued again by hand', async () => {
      const store = await makeStore();
      const w = await world(store);
      await register(store, w.integrationId);
      await change(store, w.id, 'a');
      const [event] = await claim(store, w.id);
      const failed = (nextAttemptAt: Date | null) => store.partnerEvents.pushFailed({ seq: event!.seq, at: plus(1), status: null, error: 'timeout', nextAttemptAt });
      await failed(plus(60_000));
      expect(await store.partnerEvents.pushList(w.integrationId, 'pending', 10)).toMatchObject([{ lastError: 'timeout', nextAttemptAt: plus(60_000), deadAt: null }]);
      await claim(store, w.id, plus(60_000));
      await failed(null);
      expect(await store.partnerEvents.pushList(w.integrationId, 'pending', 10)).toEqual([]);
      expect(await store.partnerEvents.pushList(w.integrationId, 'dead', 10)).toMatchObject([{ attempts: 2, deadAt: plus(1) }]);
      const again = (integrationId = w.integrationId) => store.partnerEvents.pushAgain({ integrationId, seq: event!.seq, at: plus(100_000) });
      expect(await again(randomUUID())).toBe('not_found');
      expect(await again()).toBe('queued');
      expect(await claim(store, w.id, plus(100_000))).toMatchObject([{ attempts: 1, queuedAt: plus(100_000), deadAt: null }]);
      await store.partnerEvents.pushed({ seq: event!.seq, at: plus(100_001), status: 200 });
      expect(await again()).toBe('delivered');
    });

    it('sends nothing more once the address is removed or the connection ends', async () => {
      const store = await makeStore();
      const [w, d] = [await world(store), await world(store, 'SONDOK')];
      for (const x of [w, d]) {
        await register(store, x.integrationId);
        await change(store, x.id, 'a');
      }
      expect(await store.partnerEvents.removeWebhook({ integrationId: w.integrationId, at, audit: [] })).toBe(true);
      expect(await store.partnerEvents.removeWebhook({ integrationId: randomUUID(), at, audit: [] })).toBe(false);
      expect(await claim(store, w.id)).toEqual([]);
      expect(await store.partnerEvents.connectedProfiles()).toEqual(expect.arrayContaining([w.id, d.id]));
      await store.integrations.disconnect(d.integrationId, at);
      expect(await claim(store, d.id)).toEqual([]);
      expect(await store.partnerEvents.pushList(d.integrationId, 'dead', 10)).toMatchObject([{ lastError: 'disconnected' }]);
      expect(await store.partnerEvents.connectedProfiles()).not.toContain(d.id);
      expect(await register(store, d.integrationId)).toEqual({ kind: 'not_connected' });
    });
  });
}
