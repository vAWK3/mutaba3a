import { describe, expect, it } from 'vitest';
import type { CollectionPolicyInput } from '../../collections/records.js';
import type { LedgerStore } from '../ports.js';

/**
 * MUT-2322 (epic MUT-2321) contract, in memory and on Postgres: a profile's collection policy (one versioned row over
 * the defaults), sequences (one open per customer and currency, optimistic changes, lists) and the reminder log's step
 * columns and hand-logged channels. The Postgres store is shared with other suites, so each check reads only what it wrote.
 */
export function describeCollectionsStoreContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const year = 1950 + Math.floor(Math.random() * 50);
  const at = (minute: number) => new Date(Date.UTC(year, 2, 3, 8, minute));
  const policy = (over: Partial<CollectionPolicyInput> = {}): CollectionPolicyInput => ({ stages: null, autoStart: false, minDaysBetweenSteps: null, caseMinDaysOverdue: null, caseMinAmount: null, caseMinAttempts: null, defaultLevel: null, ...over });

  async function world(store: LedgerStore) {
    const { user, personalOrganization } = await store.users.create({ email: `t-${unique()}@collect.ps`, displayName: 'Rana Haddad', passwordHash: null, locale: 'ar', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: at(0) });
    const customer = await store.customers.create({ organizationId: personalOrganization.id, name: 'Acme', email: null, phone: null, notes: null }, at(0));
    return { user, org: personalOrganization.id, customer };
  }

  describe(`${name} collections store (MUT-2322)`, () => {
    it('collectionPushLog (MUT-2339): a person is claimed once a day', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.collectionPushLog.claim(w.user.id, '2026-11-06', at(1))).toBe(true);
      expect(await store.collectionPushLog.claim(w.user.id, '2026-11-06', at(2))).toBe(false);
      expect(await store.collectionPushLog.claim(w.user.id, '2026-11-07', at(3))).toBe(true);
    });

    it('homeDismissals (MUT-2341): one row per profile, person and item; put replaces; remove says whether there was one', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.homeDismissals.listOf(w.org, w.user.id)).toEqual([]);
      await store.homeDismissals.put({ organizationId: w.org, userId: w.user.id, item: 'collection_steps_due', until: '2026-11-07', at: at(1) });
      await store.homeDismissals.put({ organizationId: w.org, userId: w.user.id, item: 'collection_steps_due', until: '2026-11-08', at: at(2) });
      expect(await store.homeDismissals.listOf(w.org, w.user.id)).toEqual([{ item: 'collection_steps_due', until: '2026-11-08' }]);
      const other = await world(store);
      expect(await store.homeDismissals.listOf(w.org, other.user.id)).toEqual([]);
      expect(await store.homeDismissals.remove(w.org, w.user.id, 'collection_steps_due')).toBe(true);
      expect(await store.homeDismissals.remove(w.org, w.user.id, 'collection_steps_due')).toBe(false);
    });

    it('customers.setCollectionLevel and the policy’s defaultLevel (MUT-2338): kept, without moving the customer’s version', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.customers.collectionLevelOf(w.org, w.customer.id)).toBeNull();
      expect(await store.customers.setCollectionLevel(w.org, w.customer.id, 'ESCALATE')).toBe(true);
      expect(await store.customers.collectionLevelOf(w.org, w.customer.id)).toBe('ESCALATE');
      expect(await store.customers.getById(w.org, w.customer.id)).toMatchObject({ version: w.customer.version, updatedAt: w.customer.updatedAt });
      const other = (await world(store)).org;
      expect(await store.customers.setCollectionLevel(other, w.customer.id, 'REMINDERS')).toBe(false);
      expect(await store.customers.collectionLevelOf(other, w.customer.id)).toBeNull();
      await store.collectionPolicies.put({ organizationId: w.org, expectedVersion: 1, policy: policy({ defaultLevel: 'ESCALATE' }), userId: w.user.id, at: at(1) });
      expect((await store.collectionPolicies.get(w.org))?.defaultLevel).toBe('ESCALATE');
    });

    it('collectionPolicies: none is version 1; each write moves it by one; a stale version changes nothing; auto start is listed', async () => {
      const store = await makeStore();
      const w = await world(store);
      expect(await store.collectionPolicies.get(w.org)).toBeNull();
      const stages = [{ key: 'firm' as const, offsetDays: 5, deadlineDays: null }, { key: 'prelegal' as const, offsetDays: 40, deadlineDays: 14 }];
      const first = await store.collectionPolicies.put({ organizationId: w.org, expectedVersion: 1, policy: policy({ stages, autoStart: true, caseMinAmount: { ILS: '100000' } }), userId: w.user.id, at: at(1) });
      expect(first).toMatchObject({ kind: 'updated', record: { organizationId: w.org, stages, autoStart: true, caseMinAmount: { ILS: '100000' }, version: 2, updatedByUserId: w.user.id } });
      expect((await store.collectionPolicies.put({ organizationId: w.org, expectedVersion: 1, policy: policy(), userId: w.user.id, at: at(2) })).kind).toBe('stale');
      expect(await store.collectionPolicies.autoStartProfiles()).toContain(w.org);
      const second = await store.collectionPolicies.put({ organizationId: w.org, expectedVersion: 2, policy: policy(), userId: w.user.id, at: at(3) });
      expect(second).toMatchObject({ kind: 'updated', record: { stages: null, autoStart: false, caseMinAmount: null, version: 3 } });
      expect(await store.collectionPolicies.autoStartProfiles()).not.toContain(w.org);
    });

    it('collectionSequences: one open per customer and currency; changes at the version read; lists by state', async () => {
      const store = await makeStore();
      const w = await world(store);
      const start = (currency: string, minute: number) => store.collectionSequences.start({ organizationId: w.org, customerId: w.customer.id, currency, anchorOn: '2026-10-15', userId: w.user.id, at: at(minute) });
      const created = await start('ILS', 1);
      expect(created).toMatchObject({ kind: 'created', record: { state: 'ACTIVE', anchorOn: '2026-10-15', version: 1, startedByUserId: w.user.id, pauseReason: null, endReason: null } });
      if (created.kind !== 'created') return;
      expect(await start('ILS', 2)).toMatchObject({ kind: 'exists', record: { id: created.record.id } });
      expect((await start('USD', 3)).kind).toBe('created');
      expect((await store.collectionSequences.start({ organizationId: w.org, customerId: '00000000-0000-4000-8000-0000000000c1', currency: 'ILS', anchorOn: '2026-10-15', userId: null, at: at(4) })).kind).toBe('not_found');
      const paused = await store.collectionSequences.update(w.org, created.record.id, 1, { state: 'PAUSED', pausedAt: at(5), pauseReason: 'PROMISED', promisedOn: '2026-11-20' }, at(5));
      expect(paused).toMatchObject({ kind: 'updated', record: { state: 'PAUSED', pauseReason: 'PROMISED', promisedOn: '2026-11-20', version: 2 } });
      expect((await store.collectionSequences.update(w.org, created.record.id, 1, { state: 'ACTIVE' }, at(6))).kind).toBe('stale');
      expect((await store.collectionSequences.list(w.org, { states: ['PAUSED'] }, { limit: 10, cursor: null })).items.map((q) => q.id)).toEqual([created.record.id]);
      expect((await store.collectionSequences.openOf(w.org, w.customer.id)).map((q) => q.currency)).toEqual(['ILS', 'USD']);
      const ended = await store.collectionSequences.update(w.org, created.record.id, 2, { state: 'ENDED', endedAt: at(7), endReason: 'STOPPED', pausedAt: null, pauseReason: null, promisedOn: null }, at(7));
      expect(ended).toMatchObject({ kind: 'updated', record: { state: 'ENDED', endReason: 'STOPPED', pauseReason: null } });
      // Ended: a new one may start; the newest is the one read.
      const again = await start('ILS', 8);
      expect(again.kind).toBe('created');
      expect((await store.collectionSequences.latestOf(w.org, w.customer.id, 'ILS'))?.id).toBe(again.kind === 'created' ? again.record.id : null);
      expect((await store.collectionSequences.get(w.org, created.record.id))?.state).toBe('ENDED');
      const open = await store.collectionSequences.listOpen({ limit: 1000, cursor: null });
      expect(open.items.filter((q) => q.organizationId === w.org).map((q) => q.currency).sort()).toEqual(['ILS', 'USD']);
    });

    it('the reminder log keeps a step’s sequence and stage and the hand-logged channels; the reminders’ history reads sends only', async () => {
      const store = await makeStore();
      const w = await world(store);
      const seq = await store.collectionSequences.start({ organizationId: w.org, customerId: w.customer.id, currency: 'ILS', anchorOn: '2026-10-15', userId: w.user.id, at: at(1) });
      if (seq.kind !== 'created') throw new Error('no sequence');
      const record = (minute: number, over: Record<string, unknown>) => store.customerReminders.record({ organizationId: w.org, customerId: w.customer.id, userId: w.user.id, at: at(minute), currency: 'ILS', channel: 'WHATSAPP', messageLanguage: 'ar', receivableIds: [], ...over });
      const step = await record(2, { sequenceId: seq.record.id, stage: 'friendly' });
      await record(3, { channel: 'PHONE_CALL' });
      await record(4, { channel: 'LETTER', registered: true });
      expect(step).toMatchObject({ sequenceId: seq.record.id, stage: 'friendly', registered: null });
      expect((await store.customerReminders.logOf(w.org, w.customer.id, 'ILS')).map((r) => [r.channel, r.stage, r.registered])).toEqual([
        ['WHATSAPP', 'friendly', null],
        ['PHONE_CALL', null, null],
        ['LETTER', null, true],
      ]);
      expect((await store.customerReminders.stepsOf(w.org, [seq.record.id])).get(seq.record.id)?.map((r) => r.stage)).toEqual(['friendly']);
      expect((await store.customerReminders.history(w.org, w.customer.id, { limit: 10 })).map((r) => r.channel)).toEqual(['WHATSAPP']);
      expect((await store.customerReminders.lastByCurrency(w.org, w.customer.id)).get('ILS')?.channel).toBe('WHATSAPP');
      expect(await store.customerReminders.logOf(w.org, w.customer.id, 'USD')).toEqual([]);
    });
  });
}
