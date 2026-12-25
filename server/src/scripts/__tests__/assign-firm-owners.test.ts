import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../../repositories/prisma.js';
import { assignFirmOwners, reportLines } from '../assign-firm-owners.js';

/**
 * MUT-2651 (ADR-792): the Postgres constraint trigger of migration `mut2651_firm_owner` and the one-time script. Other
 * test files share the database, so every run here is narrowed to this test's own firms.
 */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('assign-firm-owners (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const db = new PrismaClient({ datasources: { db: { url } } });
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
  });

  const day = (n: number, hour = 8) => new Date(Date.UTC(2026, 0, n, hour));

  async function firm(name = 'Firm') {
    const org = await store.organizations.create({ name, slug: `own-${randomUUID().slice(0, 12)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' });
    return org.id;
  }
  async function account(at: Date) {
    const tag = randomUUID().slice(0, 8);
    const user = await db.user.create({ data: { email: `own-${tag}@firm.ps`, displayName: `P ${tag}`, passwordHash: 'x', locale: 'en', passwordChangedAt: at, createdAt: at, updatedAt: at } });
    return user.id;
  }
  const join = (userId: string, organizationId: string, role: 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER' = 'OWNER') => db.membership.create({ data: { userId, organizationId, role, createdAt: day(20) } });
  const named = async (id: string) => (await db.organization.findUniqueOrThrow({ where: { id }, select: { firmOwnerUserId: true, firmOwnerAuto: true } }));
  const audits = (id: string) => db.auditEvent.findMany({ where: { organizationId: id, entityType: 'organization', entityId: id }, orderBy: { createdAt: 'asc' } });
  /** A firm as it stood before this migration: people, no owner, and the trigger told to leave it to the script. */
  async function legacy(name: string, people: Array<[Date, 'OWNER' | 'BOOKKEEPER' | 'SUBMITTER']>) {
    const id = await firm(name);
    await db.organization.update({ where: { id }, data: { firmOwnerAuto: false } });
    const users: string[] = [];
    for (const [at, role] of people) {
      const userId = await account(at);
      await join(userId, id, role);
      users.push(userId);
    }
    return { id, users };
  }

  describe('the database guard', () => {
    it('names the first to join a new firm, moves on demotion and removal, and survives the owner’s account being deleted', async () => {
      const id = await firm();
      const [older, newer] = [await account(day(1)), await account(day(5))];
      await join(newer, id);
      expect(await named(id)).toMatchObject({ firmOwnerUserId: newer });
      await join(older, id);
      expect(await named(id)).toMatchObject({ firmOwnerUserId: newer });
      await db.membership.update({ where: { userId_organizationId: { userId: newer, organizationId: id } }, data: { role: 'SUBMITTER' } });
      expect(await named(id)).toMatchObject({ firmOwnerUserId: older });
      await db.membership.update({ where: { userId_organizationId: { userId: newer, organizationId: id } }, data: { role: 'OWNER' } });
      await db.$transaction([db.membership.delete({ where: { userId_organizationId: { userId: older, organizationId: id } } }), db.user.delete({ where: { id: older } })]);
      expect(await named(id)).toMatchObject({ firmOwnerUserId: newer });
      await db.membership.delete({ where: { userId_organizationId: { userId: newer, organizationId: id } } });
      expect(await named(id)).toEqual({ firmOwnerUserId: null, firmOwnerAuto: true });
      expect((await audits(id)).map((a) => a.action)).toContain('organization.owner_transferred');
    });

    it('settles once per transaction, whatever order the rows are written in', async () => {
      const id = await firm();
      const [first, second] = [await account(day(1)), await account(day(2))];
      await db.$transaction([join(second, id), join(first, id)]);
      expect(await named(id)).toMatchObject({ firmOwnerUserId: first });
    });

    it('leaves an older firm to the script, and never names an owner on a business a person owns', async () => {
      const old = await legacy('Old', [[day(1), 'OWNER']]);
      expect(await named(old.id)).toEqual({ firmOwnerUserId: null, firmOwnerAuto: false });
      const owner = await account(day(1));
      const mine = await firm('Mine');
      await db.organization.update({ where: { id: mine }, data: { ownerUserId: owner, profileType: 'BUSINESS' } });
      await join(owner, mine);
      expect(await named(mine)).toMatchObject({ firmOwnerUserId: null });
    });
  });

  describe('assignFirmOwners', () => {
    it('flags a pick the Team mirror would not make, and says whether that business is mirrored', async () => {
      const mine = await legacy('Mirrored', [[day(9), 'OWNER'], [day(3), 'OWNER']]);
      const earliest = mine.users[1]!;
      const [firstById] = [...mine.users].sort((a, b) => a.localeCompare(b));
      const run = await assignFirmOwners(db, { only: [mine.id], teamSourceOf: async () => 'MIRROR' });
      expect(run.plans[0]).toMatchObject({ differsFromTeamPick: firstById !== earliest, team: 'MIRROR' });
      const differs = firstById === earliest ? 0 : 1;
      expect(reportLines(run.plans, false).join('\n')).toContain(`(first partner by user id): ${differs}; already mirrored: ${differs}`);
    });

    it('leaves a partner-made business that waits for its first sign-in, and lists it apart', async () => {
      const id = await firm('Waiting');
      await db.auditEvent.create({ data: { organizationId: id, actorType: 'SYSTEM', action: 'organization.provisioned_for_partner', entityType: 'organization', entityId: id } });
      const run = await assignFirmOwners(db, { apply: true, only: [id] });
      expect(run.assigned).toBe(0);
      expect(run.plans[0]).toMatchObject({ owner: null, awaitingPartnerSignIn: true });
      expect((await named(id)).firmOwnerUserId).toBeNull();
      expect(reportLines(run.plans, true).join('\n')).toContain('waiting for their first sign-in (left as they are): 1');
    });

    it('dry run writes nothing; apply assigns once with one audit row, and a second apply does nothing', async () => {
      const partners = await legacy('Partners', [[day(9), 'OWNER'], [day(3), 'OWNER'], [day(1), 'SUBMITTER']]);
      const noPartner = await legacy('No partner', [[day(2), 'BOOKKEEPER'], [day(2, 20), 'SUBMITTER']]);
      const empty = await legacy('Empty', []);
      const only = [partners.id, noPartner.id, empty.id];

      const dry = await assignFirmOwners(db, { only });
      expect(dry.assigned).toBe(0);
      const by = new Map(dry.plans.map((p) => [p.organizationId, p]));
      expect(by.get(partners.id)!.owner).toMatchObject({ userId: partners.users[1], role: 'OWNER', flags: [] });
      expect(by.get(noPartner.id)!.owner).toMatchObject({ userId: noPartner.users[0], role: 'BOOKKEEPER', flags: ['NOT_A_PARTNER', 'CLOSE_CALL'] });
      expect(by.get(empty.id)!.owner).toBeNull();
      for (const id of only) expect((await named(id)).firmOwnerUserId).toBeNull();
      expect(await audits(partners.id)).toHaveLength(0);
      const report = reportLines(dry.plans, false).join('\n');
      expect(report).toContain('DRY RUN, nothing changed. Would assign: 2');
      expect(report).toContain('CHECK: NOT_A_PARTNER, CLOSE_CALL');

      expect((await assignFirmOwners(db, { apply: true, only })).assigned).toBe(2);
      expect(await named(partners.id)).toEqual({ firmOwnerUserId: partners.users[1], firmOwnerAuto: false });
      expect((await audits(partners.id)).map((a) => [a.action, (a.metadata as { reason: string }).reason])).toEqual([['organization.owner_assigned', 'one_time_script']]);
      expect(await named(empty.id)).toEqual({ firmOwnerUserId: null, firmOwnerAuto: true });

      const again = await assignFirmOwners(db, { apply: true, only });
      expect(again.assigned).toBe(0);
      expect(again.plans.map((p) => p.organizationId)).toEqual([empty.id]);
      expect(await audits(partners.id)).toHaveLength(1);
    });
  });
}
