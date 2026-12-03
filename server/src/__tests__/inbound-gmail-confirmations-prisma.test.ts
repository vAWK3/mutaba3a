import { randomUUID } from 'node:crypto';
import { afterAll, describe, expect, it } from 'vitest';
import { messageIdHashOf } from '../email/inbound/envelope.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import type { LedgerStore } from '../repositories/ports.js';
import { PrismaLedgerStore } from '../repositories/prisma.js';

/**
 * MUT-1088: the Gmail-confirmation methods of the inbound-emails store, one contract on memory and on Postgres
 * (test:db): kept once per Message-ID per profile, listed to their owner until they expire and never as an arrival,
 * dismissed by their owner only, and deleted once expired.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const AT = new Date('2026-12-03T08:00:00Z');
const DAY = 86_400_000;

async function personIn(store: LedgerStore) {
  const { user, personalOrganization } = await store.users.create({
    email: `gmail-${randomUUID()}@studio.ps`,
    displayName: 'Gmail',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'en',
    personal: { name: 'Personal', slug: `personal-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: AT,
  });
  return { userId: user.id, organizationId: personalOrganization!.id };
}

function contract(name: string, make: () => LedgerStore) {
  describe(`Gmail confirmations on ${name} (MUT-1088)`, () => {
    it('kept once per Message-ID, listed to its owner until it expires, never an arrival; dismissed by its owner only; expired ones deleted', async () => {
      const store = make();
      const a = await personIn(store);
      const b = await personIn(store);
      const keep = (id: string, mid: string, expiresAt: Date) =>
        store.inboundEmails.saveGmailConfirmation(
          { id, userId: a.userId, organizationId: a.organizationId, senderId: randomUUID(), messageIdHash: messageIdHashOf(mid), subjectKey: `user:${a.userId}`, sealed: `v1.sealed.${id}`, expiresAt, receivedAt: AT },
          AT,
        );
      const first = randomUUID();
      const mid = `<${randomUUID()}@x>`;
      expect(await keep(first, mid, new Date(AT.getTime() + 7 * DAY))).toBe('created');
      // A provider retry: a new quarantine id, the same Message-ID. And our own retry: the same id.
      expect(await keep(randomUUID(), mid, new Date(AT.getTime() + 7 * DAY))).toBe('exists');
      expect(await keep(first, mid, new Date(AT.getTime() + 7 * DAY))).toBe('exists');
      const shortLived = randomUUID();
      expect(await keep(shortLived, `<${randomUUID()}@x>`, new Date(AT.getTime() + DAY))).toBe('created');

      expect((await store.inboundEmails.listGmailConfirmations(a.userId, AT)).map((r) => r.id).sort()).toEqual([first, shortLived].sort());
      expect(await store.inboundEmails.listGmailConfirmations(b.userId, AT)).toEqual([]);
      expect((await store.inboundEmails.listGmailConfirmations(a.userId, AT)).find((r) => r.id === first)).toMatchObject({ sealed: `v1.sealed.${first}`, userId: a.userId });
      expect(await store.inboundEmails.listForUser(a.userId, 20)).toEqual([]);

      // Two days on: the short one is past its day.
      const later = new Date(AT.getTime() + 2 * DAY);
      expect((await store.inboundEmails.listGmailConfirmations(a.userId, later)).map((r) => r.id)).toEqual([first]);
      expect(await store.inboundEmails.deleteExpiredGmailConfirmations(later)).toBeGreaterThanOrEqual(1);
      expect((await store.inboundEmails.listGmailConfirmations(a.userId, AT)).map((r) => r.id)).toEqual([first]);

      expect(await store.inboundEmails.dismissGmailConfirmation(b.userId, first)).toBe(false);
      expect(await store.inboundEmails.dismissGmailConfirmation(a.userId, first)).toBe(true);
      expect(await store.inboundEmails.dismissGmailConfirmation(a.userId, first)).toBe(false);
      expect(await store.inboundEmails.listGmailConfirmations(a.userId, AT)).toEqual([]);
    });
  });
}

contract('memory', () => new MemoryLedgerStore());

if (!url) {
  describe.skip('Gmail confirmations on Postgres (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  afterAll(() => store.disconnect());
  contract('Postgres', () => store);
}
