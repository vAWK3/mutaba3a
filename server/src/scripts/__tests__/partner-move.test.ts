import { randomUUID } from 'node:crypto';
import { PrismaClient } from '@prisma/client';
import { afterAll, describe, expect, it } from 'vitest';
import { PrismaLedgerStore } from '../../repositories/prisma.js';
import { PARTNER_MOVED_ACTION, runPartnerMove } from '../partner-move.js';

/** MUT-2554 (ADR-799 d9). Other test files share the database, so every run names this test's own profiles and tenant. */
const url = process.env.MUTABA3A_TEST_DATABASE_URL;

if (!url) {
  describe.skip('partner:move (set MUTABA3A_TEST_DATABASE_URL to run)', () => {
    it('skipped', () => {});
  });
} else {
  const db = new PrismaClient({ datasources: { db: { url } } });
  const store = PrismaLedgerStore.connect(url);
  afterAll(async () => {
    await db.$disconnect();
    await store.disconnect();
  });

  const T0 = new Date('2026-12-26T08:00:00.000Z');
  const minutes = (n: number) => new Date(T0.getTime() + n * 60_000);

  const profile = async (name = 'Firm') => (await store.organizations.create({ name, slug: `mv-${randomUUID().slice(0, 12)}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' })).id;
  const user = async () => (await db.user.create({ data: { email: `mv-${randomUUID().slice(0, 8)}@firm.ps`, displayName: 'P', passwordHash: 'x', locale: 'en', passwordChangedAt: T0, createdAt: T0, updatedAt: T0 } })).id;
  const join = async (organizationId: string) => {
    const userId = await user();
    await db.membership.create({ data: { userId, organizationId, role: 'OWNER', createdAt: T0 } });
    return userId;
  };
  const employee = async (organizationId: string, at: Date, deletedAt: Date | null = null) => (await db.directoryEmployee.create({ data: { organizationId, firstName: 'A', lastName: 'B', startOn: '2026-01-01', jurisdiction: 'IL', createdAt: at, updatedAt: at, deletedAt } })).id;
  const connect = (organizationId: string, tenant: string, provider: 'MTHOOL' | 'MALAFAT' = 'MTHOOL') => store.integrations.connect({ organizationId, provider, externalTenantId: tenant, displayName: 'Firm', connectedByApiKeyId: null, at: T0 });
  /** As in production: the Mthool profile with nobody in it, and the Malafat firm with its people. */
  async function scene() {
    const [from, to, tenant] = [await profile('Old'), await profile('Malafat firm'), randomUUID()];
    const connection = await connect(from, tenant);
    await connect(to, `m-${tenant}`, 'MALAFAT');
    const member = await join(to);
    return { from, to, tenant, connection, member };
  }
  async function run(options: { tenant: string; from: string; to: string; apply?: boolean }, at = minutes(10)) {
    const lines: string[] = [];
    const errors: string[] = [];
    const code = await runPartnerMove({ db, now: () => at, out: (l) => lines.push(l), err: (l) => errors.push(l) }, { apply: false, ...options });
    return { code, text: lines.join('\n'), errors: errors.join('\n') };
  }
  const holder = async (tenant: string) => (await store.integrations.findByProviderAndTenant('MTHOOL', tenant))?.organizationId;
  const audits = (organizationId: string) => db.auditEvent.findMany({ where: { organizationId, action: PARTNER_MOVED_ACTION }, orderBy: { createdAt: 'asc' } });

  describe('partner:move', () => {
    it('a dry run writes nothing', async () => {
      const s = await scene();
      const res = await run(s);
      expect(res.code).toBe(0);
      expect(res.text).toContain(`would move: MTHOOL tenant ${s.tenant} from ${s.from} to ${s.to}`);
      expect(res.text).toContain('dry run: nothing written');
      expect(await holder(s.tenant)).toBe(s.from);
      expect(await audits(s.from)).toHaveLength(0);
      expect(await audits(s.to)).toHaveLength(0);
    });

    it('moves the same row, closes waiting notices, ends this tenant’s grants only, turns delegation off and audits both', async () => {
      const s = await scene();
      await db.integration.update({ where: { id: s.connection.id }, data: { delegationEnabledAt: T0, delegationEnabledBy: s.member, webhookUrl: 'https://mthool.test/hook', webhookSecret: 'x' } });
      const event = { provider: 'MTHOOL' as const, integrationId: s.connection.id, organizationId: s.from, type: 'entitlements.changed', version: 1, createdAt: T0 };
      await db.partnerEvent.createMany({ data: [{ ...event, queuedAt: T0, nextAttemptAt: T0 }, { ...event, deliveredAt: T0 }] });
      const client = async (provider: 'MTHOOL' | 'MALAFAT') => (await db.oAuthClient.create({ data: { id: `mv-${randomUUID()}`, kind: 'CIMD', clientName: 'X', redirectUris: [], createdAt: T0, provider } })).id;
      const grant = async (clientId: string, tenantId: string) => (await db.oAuthGrant.create({ data: { userId: s.member, clientId, redirectUri: 'https://x.test', scopes: [], resource: 'r', tenantId, createdAt: T0, expiresAt: minutes(9999) } })).id;
      const mthool = await client('MTHOOL');
      const mine = await grant(mthool, s.tenant);
      const others = [await grant(mthool, randomUUID()), await grant(await client('MALAFAT'), s.tenant)];

      const res = await run({ ...s, apply: true });
      expect(res).toMatchObject({ code: 0, errors: '' });
      expect(res.text).toContain('1 waiting notice(s) closed, 1 sign-in grant(s) ended, delegation off');
      const row = await db.integration.findUniqueOrThrow({ where: { id: s.connection.id } });
      expect(row).toMatchObject({ organizationId: s.to, externalTenantId: s.tenant, status: 'CONNECTED', delegationEnabledAt: null, delegationEnabledBy: null, webhookUrl: 'https://mthool.test/hook' });
      const events = await db.partnerEvent.findMany({ where: { integrationId: s.connection.id }, orderBy: { seq: 'asc' } });
      expect(events.map((e) => [e.deadAt !== null, e.lastError])).toEqual([[true, 'moved'], [false, null]]);
      expect((await db.oAuthGrant.findUniqueOrThrow({ where: { id: mine } })).revokedReason).toBe('integration_disconnected');
      for (const id of others) expect((await db.oAuthGrant.findUniqueOrThrow({ where: { id } })).revokedAt).toBeNull();
      const [a, b] = [await audits(s.from), await audits(s.to)];
      for (const rows of [a, b]) {
        expect(rows).toHaveLength(1);
        expect(rows[0]).toMatchObject({ entityId: s.connection.id, metadata: { from: s.from, to: s.to, back: false, webhooksClosed: 1, grantsEnded: 1 } });
      }
      expect(await store.organizations.getById(s.from)).not.toBeNull();
      expect((await store.integrations.findByOrganizationAndProvider(s.to, 'MALAFAT'))?.status).toBe('CONNECTED');
    });

    it('a second run says already done and writes nothing', async () => {
      const s = await scene();
      await run({ ...s, apply: true });
      const again = await run({ ...s, apply: true }, minutes(20));
      expect(again.code).toBe(0);
      expect(again.text).toContain('already done');
      expect(await audits(s.from)).toHaveLength(1);
      expect(await audits(s.to)).toHaveLength(1);
    });

    it('two runs at once move it once', async () => {
      const s = await scene();
      const both = await Promise.all([run({ ...s, apply: true }), run({ ...s, apply: true })]);
      expect(both.map((r) => r.code)).toEqual([0, 0]);
      expect(await audits(s.to)).toHaveLength(1);
    });

    it('goes back although the firm has members, and after that a forward move gets the full check again', async () => {
      const s = await scene();
      // Someone the firm had before the move doesn't hold it there.
      await employee(s.to, minutes(1));
      await run({ ...s, apply: true });
      const back = await run({ tenant: s.tenant, from: s.to, to: s.from, apply: true }, minutes(20));
      expect(back).toMatchObject({ code: 0, errors: '' });
      expect(back.text).toContain('moved back');
      expect(await holder(s.tenant)).toBe(s.from);
      expect(await db.membership.count({ where: { organizationId: s.to } })).toBe(1);

      await join(s.from);
      const forward = await run({ ...s, apply: true }, minutes(30));
      expect(forward.code).toBe(1);
      expect(forward.errors).toContain('--from has 1 member(s)');
      expect(await holder(s.tenant)).toBe(s.from);
    });

    it('does not go back once an employee was added after the move', async () => {
      const s = await scene();
      await run({ ...s, apply: true });
      await employee(s.to, minutes(15));
      const back = await run({ tenant: s.tenant, from: s.to, to: s.from, apply: true }, minutes(20));
      expect(back.code).toBe(1);
      expect(back.errors).toContain('--from has 1 employee(s) newer than the move');
      expect(await holder(s.tenant)).toBe(s.to);
    });

    const LATE = minutes(15);
    const addedLater: Array<[string, (organizationId: string, employeeId: string) => Promise<unknown>]> = [
      ['payslip(s)', (organizationId, employeeId) => db.payslip.create({ data: { id: randomUUID(), organizationId, employeeId, month: '2026-11', attachmentId: randomUUID(), uploadedAt: LATE } })],
      ['Form 101 version(s)', (organizationId, employeeId) => db.form101Version.create({ data: { id: randomUUID(), organizationId, employeeId, taxYear: 2026, versionNo: 1, status: 'DRAFT', rulesVersion: '2026', data: {}, carriedParts: [], confirmedParts: [], createdAt: LATE, updatedAt: LATE } })],
      ['filed month(s) of hours', (organizationId, employeeId) => db.payrollHoursFiling.create({ data: { organizationId, employeeId, month: '2026-11', provider: 'MTHOOL', version: 1, figuresSealed: 'x', figuresDigest: 'x', firstFiledAt: LATE, figuresAt: LATE, updatedAt: LATE } })],
    ];
    it.each(addedLater)('does not go back once there are new %s, even for an employee the firm already had', async (what, add) => {
      const s = await scene();
      const earlier = await employee(s.to, T0);
      await run({ ...s, apply: true });
      await add(s.to, earlier);
      const back = await run({ tenant: s.tenant, from: s.to, to: s.from, apply: true }, minutes(20));
      expect(back).toMatchObject({ code: 1, errors: `[partner:move] refused: --from has 1 ${what} newer than the move` });
      expect(await holder(s.tenant)).toBe(s.to);
    });

    it('the way back is only for a move this script made, to where it came from', async () => {
      const s = await scene();
      await run({ ...s, apply: true });
      const elsewhere = await run({ tenant: s.tenant, from: s.to, to: await profile(), apply: true }, minutes(20));
      expect(elsewhere.code).toBe(1);
      expect(elsewhere.errors).toContain('--from has 1 member(s)');
      expect(await holder(s.tenant)).toBe(s.to);
    });

    const held: Array<[string, string, (organizationId: string) => Promise<unknown>]> = [
      ['members', '1 member(s)', join],
      ['employees', '1 employee(s)', (o) => employee(o, T0)],
      ['removed employees', '1 employee(s)', (o) => employee(o, T0, T0)],
      ['payroll', '1 payroll row(s)', async (o) => db.employeePayroll.create({ data: { organizationId: o, employeeId: await employee(o, T0) } })],
      ['payslips', '1 payslip(s)', async (o) => db.payslip.create({ data: { id: randomUUID(), organizationId: o, employeeId: await employee(o, T0), month: '2026-11', attachmentId: randomUUID(), uploadedAt: T0 } })],
      ['Form 101', '1 Form 101 version(s)', async (o) => db.form101Version.create({ data: { id: randomUUID(), organizationId: o, employeeId: await employee(o, T0), taxYear: 2026, versionNo: 1, status: 'DRAFT', rulesVersion: '2026', data: {}, carriedParts: [], confirmedParts: [], createdAt: T0, updatedAt: T0 } })],
      ['a Form 101 invitation', '1 Form 101 invitation(s)', async (o) => db.form101Invitation.create({ data: { id: randomUUID(), organizationId: o, employeeId: await employee(o, T0), taxYear: 2026, tokenDigest: randomUUID(), contactKind: 'EMAIL', contactSealed: 'x', locale: 'ar', expiresAt: minutes(99), createdAt: T0 } })],
      ['filed hours', '1 filed month(s) of hours', async (o) => db.payrollHoursFiling.create({ data: { organizationId: o, employeeId: await employee(o, T0), month: '2026-11', provider: 'MTHOOL', version: 1, figuresSealed: 'x', figuresDigest: 'x', firstFiledAt: T0, figuresAt: T0, updatedAt: T0 } })],
      ['a live MTHOOL key', '1 live MTHOOL API key(s)', (o) => db.apiKey.create({ data: { organizationId: o, provider: 'MTHOOL', name: 'k', environment: 'test', prefix: randomUUID().slice(0, 8), keyHash: randomUUID().replaceAll('-', '').repeat(2), scopes: [] } })],
    ];
    it.each(held)('refuses when --from has %s', async (_what, says, add) => {
      const s = await scene();
      await add(s.from);
      for (const apply of [false, true]) {
        const res = await run({ ...s, apply });
        expect(res.code).toBe(1);
        expect(res.errors).toContain(says);
      }
      expect(await holder(s.tenant)).toBe(s.from);
      expect(await audits(s.from)).toHaveLength(0);
    });

    it.each(['CONNECTED', 'DISCONNECTED'] as const)('refuses when --to has an MTHOOL row, %s', async (status) => {
      const s = await scene();
      const other = await connect(s.to, randomUUID());
      if (status === 'DISCONNECTED') await store.integrations.disconnect(other.id, T0);
      const res = await run({ ...s, apply: true });
      expect(res.code).toBe(1);
      expect(res.errors).toContain(`--to already has an MTHOOL connection (${status})`);
      expect(await holder(s.tenant)).toBe(s.from);
    });

    it('refuses a tenant that is unknown, on another profile or disconnected', async () => {
      const s = await scene();
      const says = 'this tenant is not connected to --from';
      expect((await run({ ...s, tenant: randomUUID(), apply: true })).errors).toContain(says);
      expect((await run({ ...s, from: await profile(), apply: true })).errors).toContain(says);
      await store.integrations.disconnect(s.connection.id, T0);
      const res = await run({ ...s, apply: true });
      expect(res.code).toBe(1);
      expect(res.errors).toContain(says);
    });

    it('refuses an unknown profile, the same one twice and ids that are not uuids', async () => {
      const s = await scene();
      const nobody = randomUUID();
      expect(await run({ ...s, to: nobody, apply: true })).toMatchObject({ code: 1, errors: `[partner:move] refused: no such profile: ${nobody}` });
      expect((await run({ ...s, from: nobody, apply: true })).code).toBe(1);
      expect((await run({ ...s, to: s.from.toUpperCase(), apply: true })).errors).toContain('are the same profile');
      expect((await run({ ...s, tenant: 'x', apply: true })).code).toBe(2);
      expect(await holder(s.tenant)).toBe(s.from);
    });
  });
}
