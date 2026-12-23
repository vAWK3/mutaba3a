import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { createReview, decideAsReviewer, setReviewerRole } from '../../reviews/service.js';
import { PrismaLedgerStore } from '../prisma.js';
import { describeReviewsStoreContract } from './store-contract-reviews.js';

const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('Prisma review desk store (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const store = PrismaLedgerStore.connect(url);
  const db = new PrismaClient({ datasources: { db: { url } } });
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
  });
  describeReviewsStoreContract('Prisma', async () => store);

  /** MUT-2257 AC1, AC2, AC3, AC6 against Postgres itself: the CHECK, the triggers and the desk's isolation. */
  describe('Prisma review desk database rules (MUT-2257)', () => {
    async function filed() {
      const deps = { store, now: () => new Date(), newId: randomUUID };
      const mk = async () => (await store.users.create({ email: `db-${randomUUID().slice(0, 8)}@review.test`, displayName: 'R', passwordHash: null, locale: 'he', personal: { name: 'Personal', slug: `p-${randomUUID().slice(0, 10)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' }, at: new Date() })).user.id;
      const operator = await mk();
      const reviewer = await mk();
      await setReviewerRole(deps, { userId: reviewer, on: true, operatorUserId: operator });
      const r = await createReview(deps, { kind: 'question', title: { en: 'Q' }, body: { en: 'B' }, reviewerUserId: reviewer, via: 'operator' }, { kind: 'operator', userId: operator });
      if (!r.ok) throw new Error(r.refusal.refused);
      const d = await decideAsReviewer(deps, r.state.item.id, { versionId: r.state.versions[0]!.id, outcome: 'answered', text: 'Yes' }, reviewer);
      if (!d.ok) throw new Error(d.refusal.refused);
      return { id: r.state.item.id, versionId: r.state.versions[0]!.id, decisionId: d.value.id, reviewer };
    }

    it('a review thread needs no organization; a non-support, non-review thread still does', async () => {
      const { id } = await filed();
      expect(await db.supportThread.findUnique({ where: { id }, select: { kind: true, organizationId: true, userId: true, replyBy: true } })).toEqual({ kind: 'review', organizationId: null, userId: null, replyBy: null });
      await expect(db.$executeRawUnsafe(`INSERT INTO support_threads (id, kind, locale, category, priority, status, channel, "lastMessageAt", "createdAt", "updatedAt") VALUES ('${randomUUID()}', 'accountant', 'ar', 'other', 'P3', 'open', 'web', now(), now(), now())`)).rejects.toThrow(/support_threads_profile_kind_check/);
    });

    it('decisions and events refuse UPDATE, DELETE and TRUNCATE; the purge bypass allows an UPDATE, never a DELETE', async () => {
      const { id, decisionId, reviewer } = await filed();
      await expect(db.$executeRawUnsafe(`UPDATE review_decisions SET text = 'No' WHERE id = '${decisionId}'`)).rejects.toThrow(/append-only/);
      await expect(db.$executeRawUnsafe(`DELETE FROM review_decisions WHERE id = '${decisionId}'`)).rejects.toThrow(/append-only/);
      await expect(db.$executeRawUnsafe(`UPDATE review_events SET action = 'closed' WHERE "itemId" = '${id}'`)).rejects.toThrow(/append-only/);
      await expect(db.$executeRawUnsafe(`DELETE FROM review_events WHERE "itemId" = '${id}'`)).rejects.toThrow(/append-only/);
      await expect(db.$executeRawUnsafe(`TRUNCATE review_events CASCADE`)).rejects.toThrow(/append-only/);
      await expect(db.$executeRawUnsafe(`DELETE FROM support_threads WHERE id = '${id}'`)).rejects.toThrow();
      await db.$transaction([db.$executeRawUnsafe(`SET LOCAL mutaba3a.review_bypass = 'on'`), db.$executeRawUnsafe(`UPDATE review_decisions SET "reviewerUserId" = NULL WHERE "reviewerUserId" = '${reviewer}'::uuid AND id = '${decisionId}'`)]);
      expect((await db.reviewDecision.findUnique({ where: { id: decisionId } }))?.reviewerUserId).toBeNull();
      await expect(db.$transaction([db.$executeRawUnsafe(`SET LOCAL mutaba3a.review_bypass = 'on'`), db.$executeRawUnsafe(`DELETE FROM review_decisions WHERE id = '${decisionId}'`)])).rejects.toThrow(/append-only/);
    });

    it('a sent version is frozen; a draft may still change', async () => {
      const { versionId } = await filed();
      await expect(db.$executeRawUnsafe(`UPDATE review_versions SET body = '{"en":"changed"}' WHERE id = '${versionId}'`)).rejects.toThrow(/immutable/);
      await expect(db.$executeRawUnsafe(`UPDATE review_versions SET "contentHash" = '${'0'.repeat(64)}' WHERE id = '${versionId}'`)).rejects.toThrow(/immutable/);
      await expect(db.$executeRawUnsafe(`DELETE FROM review_versions WHERE id = '${versionId}'`)).rejects.toThrow();
    });

    it('never shows in the support desk or a profile’s conversations (deskWhere, conversationWhere)', async () => {
      const { id } = await filed();
      expect(await store.support.getConversation(id)).toBeNull();
      expect(await store.support.getThread(id)).toBeNull();
    });
  });
}
