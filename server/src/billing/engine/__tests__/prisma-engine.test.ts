import { afterAll, afterEach, beforeAll, describe, expect, it, vi } from 'vitest';
import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { engineConformance } from '../contract/__tests__/conformance.js';
import { emptyState } from '../ledger.js';
import { PrismaEngineStore } from '../prisma-store.js';
import { harness } from './harness.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('the billing engine on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const prisma = new PrismaClient({ datasources: { db: { url } } });
  const store = new PrismaEngineStore(prisma);
  const TABLES = ['suite_events', 'suite_answers', 'suite_payments', 'suite_charges', 'suite_documents', 'suite_payer_requests', 'suite_orgs', 'suite_people', 'suite_manager_invites', 'suite_accounts'];
  const empty = () => prisma.$executeRawUnsafe(`TRUNCATE ${TABLES.map((t) => `"${t}"`).join(', ')}`);
  // A year of days, each its own writes. A test cut off by the clock would go on writing under the next one.
  vi.setConfig({ testTimeout: 60_000 });
  let last: ReturnType<typeof harness> | undefined;
  beforeAll(empty);
  // Nothing the engine only logs may pass unseen.
  afterEach(() => { expect(last?.errors ?? []).toEqual([]); });
  afterAll(async () => { await empty(); await prisma.$disconnect(); });

  engineConformance(async (start) => { await empty(); last = harness(start, { store, newOrg: randomUUID }); return last.adapter; });

  describe('Postgres itself', () => {
    it('refuses a second charge for one organization, line and month, whatever the rules let through', async () => {
      await empty();
      const orgId = randomUUID();
      const charge = { orgId, line: 'hr.seats', month: '2027-01', accountId: null, currency: 'ILS', amountMinor: 100, taxMinor: 0, totalMinor: 100, status: 'open' as const, invoiceId: null };
      const write = () => store.write((tx) => tx.save(emptyState(), { ...emptyState(), charges: { x: charge } }, new Date()));
      await write();
      await expect(write()).rejects.toMatchObject({ code: 'P2002' });
    });
    it('writes one at a time, and nothing of a write that throws', async () => {
      const order: string[] = [];
      const slow = store.write(async () => { order.push('a'); await new Promise((r) => setTimeout(r, 100)); order.push('a done'); });
      await new Promise((r) => setTimeout(r, 30));
      await Promise.all([slow, store.write(async () => { order.push('b'); })]);
      expect(order).toEqual(['a', 'a done', 'b']);
      await expect(store.write(async (tx) => { await tx.keepAnswer('gone', 'h', { status: 200, body: {} }, new Date()); throw new Error('no'); })).rejects.toThrow('no');
      expect(await store.write((tx) => tx.answer('gone'))).toBeNull();
    });
  });
}
