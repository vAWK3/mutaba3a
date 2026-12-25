import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../../repositories/prisma.js';
import type { IdentityProof } from '../../repositories/ports.js';
import { assertReadOnly } from '../census/core.js';
import { LINK_COUNTS_SQL, readUnconfirmedLinks, reportLines, UNCONFIRMED_LINKS_SQL } from '../identity-links-check.js';

/** MUT-1753 AC9: connections made by password, two-step on, nobody signed in through Barmajiyat since. */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;
const AT = new Date('2026-12-25T09:00:00Z');
const after = (h: number) => new Date(AT.getTime() + h * 3_600_000);

describe('identity:links-check', () => {
  it('sends SELECTs only and prints ids and counts', () => {
    for (const sql of [LINK_COUNTS_SQL, UNCONFIRMED_LINKS_SQL]) expect(() => assertReadOnly(sql)).not.toThrow();
    expect(reportLines({ total: 3, byPassword: 2, links: [{ userId: 'u1', linkedAt: 'T' }] })).toEqual(['connections: 3, by password: 2', 'by password, two-step sign-in on, no sign-in through Barmajiyat since: 1', 'u1  connected T']);
  });
});

describe.skipIf(!url)('identity:links-check on Postgres', () => {
  const store = url ? PrismaLedgerStore.connect(url) : null!;
  const db = url ? new PrismaClient({ datasources: { db: { url } } }) : null!;
  afterAll(async () => { await store?.disconnect(); await db?.$disconnect(); });

  async function person(o: { proof: IdentityProof; twoStep: boolean; signedIn?: { method: string; at: Date } }) {
    const { user, memberships } = await store.users.create({ email: `c-${randomUUID()}@studio.example`, displayName: 'R', passwordHash: 'h', locale: 'en', personal: { name: 'P', slug: `p-${randomUUID()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: AT });
    if (o.twoStep) await store.twoFactor.enable({ userId: user.id, method: 'email', totpSecretSealed: null, lastUsedStep: null, recoveryDigests: [], at: AT, keepSessionId: null, audit: [] });
    await store.barmajiyatIdentities.link({ uid: `uid-${randomUUID()}`, userId: user.id, proof: o.proof, at: after(1), audit: [] });
    if (o.signedIn) await db.auditEvent.create({ data: { organizationId: memberships[0]!.organizationId, actorType: 'USER', actorId: user.id, action: 'user.signed_in', entityType: 'user', entityId: user.id, metadata: { method: o.signedIn.method }, createdAt: o.signedIn.at } });
    return user.id;
  }

  it('lists exactly those', async () => {
    const listed = [
      await person({ proof: 'PASSWORD', twoStep: true }),
      await person({ proof: 'PASSWORD', twoStep: true, signedIn: { method: 'password', at: after(2) } }),
      await person({ proof: 'PASSWORD', twoStep: true, signedIn: { method: 'identity', at: after(0) } }),
    ];
    const quiet = [
      await person({ proof: 'PASSWORD', twoStep: true, signedIn: { method: 'identity', at: after(2) } }),
      await person({ proof: 'PASSWORD', twoStep: false }),
      await person({ proof: 'EMAIL', twoStep: true }),
      await person({ proof: 'OPERATOR', twoStep: true }),
    ];
    const found = await db.$transaction(async (tx) => {
      await tx.$executeRawUnsafe('SET TRANSACTION READ ONLY');
      return readUnconfirmedLinks({ rows: (sql) => tx.$queryRawUnsafe(sql) });
    });
    const ids = found.links.map((l) => l.userId);
    for (const id of listed) expect(ids).toContain(id);
    for (const id of quiet) expect(ids).not.toContain(id);
    expect(found.links.find((l) => l.userId === listed[0])!.linkedAt).toBe(after(1).toISOString());
    expect(found.byPassword).toBeGreaterThanOrEqual(5);
    expect(found.total).toBeGreaterThanOrEqual(found.byPassword + 2);
  });
});
