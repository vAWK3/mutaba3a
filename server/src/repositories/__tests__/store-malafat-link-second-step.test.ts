import { afterAll, describe, expect, it } from 'vitest';
import { MemoryLedgerStore } from '../memory.js';
import type { LedgerStore } from '../ports.js';
import { PrismaLedgerStore } from '../prisma.js';

/** MUT-835 (ADR-421): a link's proof keeps the second step it passed, on both stores, and a plain proof keeps none. */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const prisma = url ? PrismaLedgerStore.connect(url) : null;
afterAll(() => prisma?.disconnect());

const stores: Array<[string, () => LedgerStore]> = [['Memory', () => new MemoryLedgerStore()], ...(prisma ? [['Prisma', () => prisma] as [string, () => LedgerStore]] : [])];

describe.each(stores)('%s Malafat link proof (MUT-835)', (_name, make) => {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const at = new Date(Date.UTC(2026, 11, 4, 9, 0, 0));

  async function flowFor(store: LedgerStore) {
    const { user } = await store.users.create({ email: `l-${unique()}@studio.ps`, displayName: 'Rana', passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA', locale: 'en', personal: { name: 'Personal', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at });
    const flow = await store.malafatSignIns.create({ stateDigest: unique().padEnd(64, '0'), codeVerifier: 'v'.repeat(43), tenantSlug: 'sader', client: 'web', appChallenge: null, at, expiresAt: new Date(at.getTime() + 600_000) });
    const ticketDigest = unique().padEnd(64, '1');
    await store.malafatSignIns.issueTicket({ id: flow.id, ticketDigest, ticketExpiresAt: new Date(at.getTime() + 600_000) });
    return { user, flow, ticketDigest };
  }

  it('keeps the second step a proof passed', async () => {
    const store = make();
    const { user, flow, ticketDigest } = await flowFor(store);
    await store.malafatSignIns.proveLink({ id: flow.id, userId: user.id, at, secondStep: 'totp' });
    expect(await store.malafatSignIns.findByTicket(ticketDigest, at)).toMatchObject({ userId: user.id, linkProvenAt: at, linkSecondStep: 'totp' });
  });

  it('keeps none for a proof without it', async () => {
    const store = make();
    const { user, flow, ticketDigest } = await flowFor(store);
    await store.malafatSignIns.proveLink({ id: flow.id, userId: user.id, at });
    expect((await store.malafatSignIns.findByTicket(ticketDigest, at))?.linkSecondStep).toBeNull();
  });
});
