import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { Form101Sealer } from '../../payroll/form101/seal.js';
import { FORM_101_RULES_VERSION, type Form101Data } from '../../payroll/form101/types.js';
import type { CreateForm101VersionInput, LockForm101Input } from '../../payroll/form101/repository.js';
import type { CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-1901 storage contract (epic MUT-1884): Form 101 versions numbered per employee and year, drafts written and
 * locked once, a locked row refusing every write (AC 6), attachments one per kind and row, the last ACCEPTED for
 * carry-over, sealed personal fields never at rest in plaintext (AC 5), the purges. Memory and Postgres.
 */
export function describeLedgerStoreForm101Contract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 13, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const sealer = new Form101Sealer('test-payroll-pii-key-0123456789abcdef');
  const KNOWN_ID = '123456782';
  const CHILD_ID = '000000018';
  const userInput = (): CreateUserInput => ({
    email: `f101-${unique()}@studio.ps`,
    displayName: 'Samer Haddad',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });

  async function setup(store: LedgerStore, endOn: string | null = null) {
    const { user } = await store.users.create(userInput());
    const created = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 6, { actorId: user.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    const org = created.organization.id;
    const employee = await store.payroll.createEmployee({ organizationId: org, firstName: 'Lina', lastName: 'Khoury', idNumberSealed: null, idNumberDigest: null, idNumberLast4: null, position: null, startOn: '2018-01-01', endOn, jurisdiction: 'IL', createdByUserId: user.id, items: [], at: T0, audit: [] });
    if (employee.kind !== 'ok') throw new Error('employee');
    return { user, org, employeeId: employee.employee.id };
  }

  const form = (): Form101Data => ({
    employee: { hasIlId: true, idNumber: KNOWN_ID, lastName: 'Khoury', firstName: 'Lina', birthDate: '1990-04-01', street: 'Herzl', houseNumber: '5', city: 'Haifa', mobile: '0521234567', sex: 'F', maritalStatus: 'MARRIED' },
    children: [{ name: 'Adam', idNumber: CHILD_ID, birthDate: '2015-05-05', inCustody: true }],
    spouse: { hasIlId: true, idNumber: '000000042', lastName: 'Khoury', firstName: 'Omar', birthDate: '1989-01-01' },
    income: { startDate: '2027-01-01', salaryType: 'MONTHLY' },
  });

  const create = (org: string, employeeId: string, over: Partial<CreateForm101VersionInput> = {}): CreateForm101VersionInput => {
    const sealed = sealer.seal(form());
    return { id: randomUUID(), organizationId: org, employeeId, taxYear: 2027, supersedesId: null, rulesVersion: FORM_101_RULES_VERSION, data: sealed.data, children: sealed.children, carriedParts: [], createdByUserId: null, at: T0, ...over };
  };
  const lockInput = (at: Date): LockForm101Input => ({ declarationText: 'אני מצהיר/ה', declarationLocale: 'ar', declarationHash: 'a'.repeat(64), employeePdfAttachmentId: randomUUID(), toSignPdfAttachmentId: randomUUID(), at });

  describe(`${name} LedgerStore Form 101 contract (MUT-1901)`, () => {
    it('numbers versions per employee and tax year, and refuses an employee of another profile', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store);
      const a = await store.form101.createVersion(create(org, employeeId));
      const b = await store.form101.createVersion(create(org, employeeId));
      const other = await store.form101.createVersion(create(org, employeeId, { taxYear: 2028 }));
      expect([a, b, other].map((r) => (r.kind === 'created' ? [r.version.taxYear, r.version.versionNo, r.version.status] : r.kind))).toEqual([[2027, 1, 'DRAFT'], [2027, 2, 'DRAFT'], [2028, 1, 'DRAFT']]);
      expect((await store.form101.listVersions(org, employeeId)).map((v) => [v.taxYear, v.versionNo])).toEqual([[2028, 1], [2027, 2], [2027, 1]]);
      expect((await store.form101.listVersions(org, employeeId, 2027)).map((v) => v.versionNo)).toEqual([2, 1]);
      const stranger = await setup(store);
      expect(await store.form101.createVersion(create(stranger.org, employeeId))).toEqual({ kind: 'not_found' });
      expect(await store.form101.getVersion(stranger.org, a.kind === 'created' ? a.version.id : '')).toBeNull();
    });

    it('keeps personal fields sealed at rest: no plaintext ID, name or child ID in the row, and they open back', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store);
      const created = await store.form101.createVersion(create(org, employeeId));
      if (created.kind !== 'created') throw new Error('create');
      const full = (await store.form101.getVersion(org, created.version.id))!;
      const atRest = JSON.stringify(full);
      for (const secret of [KNOWN_ID, CHILD_ID, 'Khoury', 'Herzl', '0521234567', '000000042', 'Adam']) expect(atRest).not.toContain(secret);
      expect(full.version.data.plain).toMatchObject({ employee: { hasIlId: true, sex: 'F', maritalStatus: 'MARRIED' }, income: { salaryType: 'MONTHLY' } });
      expect(sealer.open(full.version.data, full.children)).toEqual(form());
    });

    it('writes a draft, locks it once, and refuses every write to a locked version', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store);
      const created = await store.form101.createVersion(create(org, employeeId, { carriedParts: ['B', 'F'] }));
      if (created.kind !== 'created') throw new Error('create');
      const id = created.version.id;
      const next = sealer.seal({ ...form(), children: [] });
      const updated = await store.form101.updateDraft(org, id, { data: next.data, children: next.children, confirmedParts: ['B'], at: plus(1) });
      expect(updated).toMatchObject({ kind: 'ok', value: { confirmedParts: ['B'], carriedParts: ['B', 'F'], updatedAt: plus(1) } });
      expect((await store.form101.getVersion(org, id))!.children).toEqual([]);
      expect(await store.form101.putAttachment({ id: randomUUID(), organizationId: org, versionId: id, kind: 'ID_CARD', row: null, attachmentId: randomUUID(), at: plus(2) })).toMatchObject({ kind: 'ok' });

      const locked = await store.form101.lock(org, id, lockInput(plus(3)));
      expect(locked).toMatchObject({ kind: 'ok', value: { status: 'EMPLOYEE_SIGNED', lockedAt: plus(3), employeeConfirmedAt: plus(3), declarationHash: 'a'.repeat(64), declarationLocale: 'ar' } });

      expect(await store.form101.updateDraft(org, id, { data: next.data, children: [], confirmedParts: ['B', 'C', 'F'], at: plus(4) })).toEqual({ kind: 'locked' });
      expect(await store.form101.lock(org, id, lockInput(plus(4)))).toEqual({ kind: 'locked' });
      expect(await store.form101.putAttachment({ id: randomUUID(), organizationId: org, versionId: id, kind: 'ID_CARD', row: null, attachmentId: randomUUID(), at: plus(4) })).toEqual({ kind: 'locked' });
      const after = (await store.form101.getVersion(org, id))!;
      expect(after.version).toMatchObject({ status: 'EMPLOYEE_SIGNED', confirmedParts: ['B'], lockedAt: plus(3) });
      expect(after.version.data).toEqual(next.data);
      expect(await store.form101.updateDraft(org, randomUUID(), { data: next.data, children: [], confirmedParts: [], at: plus(5) })).toEqual({ kind: 'not_found' });
    });

    it('keeps one attachment per kind and row', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store);
      const created = await store.form101.createVersion(create(org, employeeId));
      if (created.kind !== 'created') throw new Error('create');
      const id = created.version.id;
      const put = (kind: 'ID_CARD' | 'PAYSLIP', row: number | null, attachmentId: string) => store.form101.putAttachment({ id: randomUUID(), organizationId: org, versionId: id, kind, row, attachmentId, at: T0 });
      const [first, second, slip0, slip1] = [randomUUID(), randomUUID(), randomUUID(), randomUUID()];
      await put('ID_CARD', null, first);
      await put('ID_CARD', null, second);
      await put('PAYSLIP', 0, slip0);
      await put('PAYSLIP', 1, slip1);
      expect((await store.form101.listAttachments(org, id)).map((a) => [a.kind, a.row, a.attachmentId])).toEqual([['ID_CARD', null, second], ['PAYSLIP', 0, slip0], ['PAYSLIP', 1, slip1]]);
      expect(await store.form101.listAttachments(randomUUID(), id)).toEqual([]);
    });

    it('lastAccepted is null until a version is accepted', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store);
      const created = await store.form101.createVersion(create(org, employeeId));
      if (created.kind !== 'created') throw new Error('create');
      await store.form101.lock(org, created.version.id, lockInput(plus(1)));
      expect(await store.form101.lastAccepted(org, employeeId)).toBeNull();
    });

    it('MUT-1902: one live invitation per employee and year; lookups by digest; the flow’s patch; a decision once', async () => {
      const store = await makeStore();
      const { user, org, employeeId } = await setup(store);
      const inv = (taxYear: number, digest: string) => ({ id: randomUUID(), organizationId: org, employeeId, taxYear, tokenDigest: digest.padEnd(64, '0'), contactKind: 'MOBILE' as const, contactSealed: 'v1.sealed', locale: 'ar', expiresAt: plus(14 * 86_400_000), createdByUserId: user.id, at: T0 });
      const first = await store.form101.createInvitation(inv(2027, `a${unique()}`));
      const second = await store.form101.createInvitation(inv(2027, `b${unique()}`));
      const other = await store.form101.createInvitation(inv(2028, `c${unique()}`));
      if (first.kind !== 'created' || second.kind !== 'created' || other.kind !== 'created') throw new Error('create');
      expect((await store.form101.getInvitation(first.invitation.id))!.revokedAt).toEqual(T0);
      expect((await store.form101.currentInvitation(org, employeeId, 2027))!.id).toBe(second.invitation.id);
      expect((await store.form101.findInvitationByDigest(second.invitation.tokenDigest))!.id).toBe(second.invitation.id);
      expect(await store.form101.updateInvitation(second.invitation.id, { codeAttempts: 2, lockedUntil: plus(1), passcodeHash: 'h', passcodeSetAt: plus(2) })).toMatchObject({ codeAttempts: 2, lockedUntil: plus(1), passcodeHash: 'h', failedAttempts: 0 });
      expect(await store.form101.updateInvitation(randomUUID(), { codeAttempts: 1 })).toBeNull();
      expect(await store.form101.revokeInvitations(org, employeeId, 2027, plus(3))).toBe(true);
      expect(await store.form101.revokeInvitations(org, employeeId, 2027, plus(4))).toBe(false);
      expect(await store.form101.currentInvitation(org, employeeId, 2027)).toBeNull();
      expect((await store.form101.currentInvitation(org, employeeId, 2028))!.id).toBe(other.invitation.id);
      expect(await store.form101.createInvitation({ ...inv(2027, `d${unique()}`), employeeId: randomUUID() })).toEqual({ kind: 'not_found' });

      const created = await store.form101.createVersion(create(org, employeeId));
      if (created.kind !== 'created') throw new Error('version');
      const decision = { status: 'ACCEPTED' as const, reviewedByUserId: user.id, signedPdfAttachmentId: randomUUID(), signedAt: plus(5), signatureMethod: 'UPLOAD' as const, signatureValidationAt: plus(5), at: plus(5) };
      expect(await store.form101.decide(org, created.version.id, decision)).toEqual({ kind: 'locked' });
      await store.form101.lock(org, created.version.id, lockInput(plus(4)));
      expect(await store.form101.decide(org, created.version.id, decision)).toMatchObject({ kind: 'ok', value: { status: 'ACCEPTED', acceptedAt: plus(5), signatureMethod: 'UPLOAD', reviewedByUserId: user.id } });
      expect(await store.form101.decide(org, created.version.id, { status: 'REJECTED', reviewedByUserId: user.id, rejectedReason: 'x', at: plus(6) })).toEqual({ kind: 'locked' });
      expect((await store.form101.lastAccepted(org, employeeId))!.version.id).toBe(created.version.id);
      // MUT-1903: the queue holds only what waits; the accepted years feed R15.
      expect(await store.form101.listQueue(org, { limit: 10 })).toEqual([]);
      expect(await store.form101.acceptedYears(org)).toEqual([{ employeeId, taxYear: 2027 }]);
    });

    it('MUT-1903: the queue is the profile’s sent forms, oldest first, a page at a time', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store);
      const ids: string[] = [];
      for (const [i, at] of [[0, plus(30)], [1, plus(10)], [2, plus(20)]] as const) {
        const created = await store.form101.createVersion(create(org, employeeId, { taxYear: 2026 + i }));
        if (created.kind !== 'created') throw new Error('create');
        await store.form101.lock(org, created.version.id, lockInput(at));
        ids[i] = created.version.id;
      }
      const page = await store.form101.listQueue(org, { limit: 2 });
      expect(page.map((v) => v.id)).toEqual([ids[1], ids[2]]);
      expect((await store.form101.listQueue(org, { limit: 2, after: { lockedAt: page[1]!.lockedAt!, id: page[1]!.id } })).map((v) => v.id)).toEqual([ids[0]]);
      expect(await store.form101.listQueue((await setup(store)).org, { limit: 2 })).toEqual([]);
    });

    it('MUT-2542: the queue across named profiles, oldest first and bounded; one not named is never read', async () => {
      const store = await makeStore();
      const [a, b, stranger] = [await setup(store), await setup(store), await setup(store)];
      const sent = async (w: { org: string; employeeId: string }, at: Date | null) => {
        const created = await store.form101.createVersion(create(w.org, w.employeeId));
        if (created.kind !== 'created') throw new Error('create');
        if (at) await store.form101.lock(w.org, created.version.id, lockInput(at));
        return created.version.id;
      };
      const late = await sent(a, plus(30));
      const early = await sent(b, plus(10));
      await sent(stranger, plus(5));
      expect((await store.form101.listQueueAcross([a.org, b.org], 10)).map((v) => v.id)).toEqual([early, late]);
      expect((await store.form101.listQueueAcross([a.org, b.org], 1)).map((v) => v.id)).toEqual([early]);
      expect(await store.form101.listQueueAcross([], 10)).toEqual([]);
      // A form still being filled in waits on the employee, not on a check.
      const open = await setup(store);
      await sent(open, null);
      expect(await store.form101.listQueueAcross([open.org], 10)).toEqual([]);
    });

    it('MUT-1902: completes the employee’s pending payroll files only', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store);
      const id = randomUUID();
      await store.payroll.startFile({ id, organizationId: org, employeeId, kind: 'EMPLOYEE_DOCUMENT', filename: 'id.jpg', mimeType: 'image/jpeg', sizeBytes: 10, storageKey: `org/${org}/payroll/${id}`, requestId: null, at: T0 });
      const stranger = await setup(store);
      expect(await store.form101.completeFiles({ organizationId: org, employeeId: stranger.employeeId, files: [{ id, generation: '1' }], at: plus(1) })).toEqual([]);
      expect(await store.form101.completeFiles({ organizationId: org, employeeId, files: [{ id, generation: '7' }], at: plus(1) })).toEqual([id]);
      expect(await store.payroll.getFile(org, id)).toMatchObject({ status: 'READY' });
      expect(await store.form101.completeFiles({ organizationId: org, employeeId, files: [{ id, generation: '7' }], at: plus(2) })).toEqual([]);
    });

    it('goes with the employee in the retention purge, and the profile purge', async () => {
      const store = await makeStore();
      const { org, employeeId } = await setup(store, '2018-06-30');
      const created = await store.form101.createVersion(create(org, employeeId));
      if (created.kind !== 'created') throw new Error('create');
      await store.form101.createInvitation({ id: randomUUID(), organizationId: org, employeeId, taxYear: 2027, tokenDigest: unique().padEnd(64, '0'), contactKind: 'EMAIL', contactSealed: 'v1.s', locale: 'ar', expiresAt: plus(1), createdByUserId: null, at: T0 });
      await store.payroll.deleteEmployee({ organizationId: org, employeeId, at: plus(1), audit: [] });
      expect(await store.payroll.claimForPurge({ organizationId: org, employeeId, endedOnOrBefore: '2019-12-31', at: plus(2) })).toBe(true);
      expect(await store.payroll.purgeEmployee({ organizationId: org, employeeId, endedOnOrBefore: '2019-12-31', at: plus(3), audit: { organizationId: org, actorType: 'SYSTEM', actorId: null, action: 'payroll.employee.purged', entityType: 'employee', entityId: employeeId, metadata: { retentionYears: 7 }, requestId: null } })).not.toBeNull();
      expect(await store.form101.getVersion(org, created.version.id)).toBeNull();
      expect(await store.form101.listVersions(org, employeeId)).toEqual([]);
      expect(await store.form101.currentInvitation(org, employeeId, 2027)).toBeNull();
    });
  });
}
