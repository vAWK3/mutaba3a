import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { closureDeadline, GRACE_MS } from '../../accounts/closure.js';
import type { AuditEventInput, CreateUserInput, LedgerStore, NewChecklistItem } from '../ports.js';

/**
 * MUT-992 storage contract (epic MUT-989, ADR-396): employees, their checklist items and their files. The ID number's
 * uniqueness per profile (several employees with none), soft delete freeing the number, the Leaving items added once,
 * item status rules, a file completing onto its item (and replacing the earlier one), the attachments repository never
 * seeing a payroll file, the once-a-day ID view, and the profile purge. Run against the memory store and Postgres.
 */
export function describeLedgerStorePayrollContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 3, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const DAY = 86_400_000;
  const digest = () => `${unique()}${unique()}${unique()}`.padEnd(64, '0').slice(0, 64);
  const userInput = (): CreateUserInput => ({
    email: `payroll-${unique()}@studio.ps`,
    displayName: 'Samer Haddad',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });

  async function owner(store: LedgerStore) {
    const { user } = await store.users.create(userInput());
    const created = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 6, { actorId: user.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    return { user, organization: created.organization };
  }

  const START: NewChecklistItem[] = [
    { group: 'START', itemKey: 'il.id_card', templateVersion: 1, required: true, sortOrder: 10 },
    { group: 'START', itemKey: 'il.form101', templateVersion: 1, required: true, sortOrder: 20 },
  ];
  const LEAVING: NewChecklistItem[] = [{ group: 'LEAVING', itemKey: 'il.notice', templateVersion: 1, required: true, sortOrder: 10 }];
  const audit = (organizationId: string, userId: string, action: string, entityId: string | null = null): AuditEventInput => ({ organizationId, actorType: 'USER', actorId: userId, action, entityType: 'employee', entityId, metadata: { as: 'owner' }, requestId: null });
  const noId = { idNumberSealed: null, idNumberDigest: null, idNumberLast4: null };

  async function employee(store: LedgerStore, organizationId: string, userId: string, over: Partial<{ idNumberDigest: string | null; lastName: string; endOn: string | null }> = {}) {
    const result = await store.payroll.createEmployee({
      organizationId,
      firstName: 'Lina',
      lastName: over.lastName ?? 'Khoury',
      ...noId,
      ...(over.idNumberDigest ? { idNumberSealed: 'v1.sealed.value', idNumberDigest: over.idNumberDigest, idNumberLast4: '6782' } : {}),
      position: null,
      startOn: '2026-11-01',
      endOn: over.endOn ?? null,
      jurisdiction: 'IL',
      createdByUserId: userId,
      items: START,
      at: T0,
      audit: [audit(organizationId, userId, 'payroll.employee.created')],
    });
    return result;
  }

  async function fileOn(store: LedgerStore, organizationId: string, employeeId: string) {
    const id = randomUUID();
    return store.payroll.startFile({ id, organizationId, employeeId, kind: 'EMPLOYEE_DOCUMENT', filename: 'form.pdf', mimeType: 'application/pdf', sizeBytes: 100, storageKey: `org/${organizationId}/payroll/${id}`, requestId: null, at: T0 });
  }

  describe(`${name} LedgerStore payroll contract (MUT-992)`, () => {
    it('creates an employee with its items and audit row; lists by last name; counts the active', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const a = await employee(store, organization.id, user.id);
      const b = await employee(store, organization.id, user.id, { lastName: 'Abbas', endOn: '2026-11-15' });
      if (a.kind !== 'ok' || b.kind !== 'ok') throw new Error('create');
      expect(a.employee).toMatchObject({ organizationId: organization.id, firstName: 'Lina', lastName: 'Khoury', startOn: '2026-11-01', endOn: null, jurisdiction: 'IL', createdByUserId: user.id, deletedAt: null });
      expect((await store.payroll.listEmployees(organization.id)).map((e) => e.lastName)).toEqual(['Abbas', 'Khoury']);
      expect((await store.payroll.listItems(organization.id, a.employee.id)).map((i) => [i.itemKey, i.status])).toEqual([
        ['il.id_card', 'PENDING'],
        ['il.form101', 'PENDING'],
      ]);
      expect(await store.payroll.countActiveEmployees(organization.id, '2026-11-15')).toBe(2);
      expect(await store.payroll.countActiveEmployees(organization.id, '2026-11-16')).toBe(1);
      const rows = (await store.audit.listByOrganization(organization.id, 20)).filter((e) => e.action === 'payroll.employee.created');
      expect(rows.map((e) => e.entityId).sort()).toEqual([a.employee.id, b.employee.id].sort());
    });

    it('an ID number is unique on the profile; many employees may have none; a delete frees it', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const d = digest();
      expect((await employee(store, organization.id, user.id)).kind).toBe('ok');
      expect((await employee(store, organization.id, user.id)).kind).toBe('ok');
      const first = await employee(store, organization.id, user.id, { idNumberDigest: d });
      expect(first.kind).toBe('ok');
      expect((await employee(store, organization.id, user.id, { idNumberDigest: d })).kind).toBe('duplicate_id');
      const other = await owner(store);
      expect((await employee(store, other.organization.id, other.user.id, { idNumberDigest: d })).kind).toBe('ok');
      if (first.kind !== 'ok') throw new Error('create');
      expect(await store.payroll.deleteEmployee({ organizationId: organization.id, employeeId: first.employee.id, at: plus(1000), audit: [] })).toBe(true);
      expect(await store.payroll.deleteEmployee({ organizationId: organization.id, employeeId: first.employee.id, at: plus(2000), audit: [] })).toBe(false);
      expect(await store.payroll.getEmployee(organization.id, first.employee.id)).toBeNull();
      expect((await employee(store, organization.id, user.id, { idNumberDigest: d })).kind).toBe('ok');
    });

    it('an update to another employee\'s number is duplicate_id; the Leaving items are added once', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const d = digest();
      await employee(store, organization.id, user.id, { idNumberDigest: d });
      const b = await employee(store, organization.id, user.id);
      if (b.kind !== 'ok') throw new Error('create');
      expect((await store.payroll.updateEmployee({ organizationId: organization.id, employeeId: b.employee.id, patch: { idNumberSealed: 'x', idNumberDigest: d, idNumberLast4: '1234' }, addItems: [], at: plus(1), audit: [] })).kind).toBe('duplicate_id');
      const ended = await store.payroll.updateEmployee({ organizationId: organization.id, employeeId: b.employee.id, patch: { endOn: '2026-12-31' }, addItems: LEAVING, at: plus(2), audit: [audit(organization.id, user.id, 'payroll.employee.ended', b.employee.id)] });
      expect(ended).toMatchObject({ kind: 'ok', employee: { endOn: '2026-12-31' } });
      await store.payroll.updateEmployee({ organizationId: organization.id, employeeId: b.employee.id, patch: { endOn: null }, addItems: [], at: plus(3), audit: [] });
      await store.payroll.updateEmployee({ organizationId: organization.id, employeeId: b.employee.id, patch: { endOn: '2027-01-31' }, addItems: LEAVING, at: plus(4), audit: [] });
      expect((await store.payroll.listItems(organization.id, b.employee.id)).map((i) => i.itemKey)).toEqual(['il.id_card', 'il.form101', 'il.notice']);
      expect((await store.payroll.updateEmployee({ organizationId: organization.id, employeeId: randomUUID(), patch: { lastName: 'X' }, addItems: [], at: plus(5), audit: [] })).kind).toBe('not_found');
    });

    it('a file completes onto its item, replaces the earlier one, and is never an attachment', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const e = await employee(store, organization.id, user.id);
      if (e.kind !== 'ok') throw new Error('create');
      const first = await fileOn(store, organization.id, e.employee.id);
      expect(first).toMatchObject({ kind: 'EMPLOYEE_DOCUMENT', status: 'PENDING_UPLOAD', employeeId: e.employee.id, scanStatus: 'PENDING' });
      const done = await store.payroll.completeItemFile({ organizationId: organization.id, employeeId: e.employee.id, itemKey: 'il.form101', fileId: first.id, generation: 'g1', userId: user.id, at: plus(1), audit: [] });
      expect(done).toMatchObject({ kind: 'ok', item: { status: 'UPLOADED', attachmentId: first.id, statusByUserId: user.id }, file: { status: 'READY', objectGeneration: 'g1' } });
      const second = await fileOn(store, organization.id, e.employee.id);
      await store.payroll.completeItemFile({ organizationId: organization.id, employeeId: e.employee.id, itemKey: 'il.form101', fileId: second.id, generation: 'g2', userId: user.id, at: plus(2), audit: [] });
      expect(await store.payroll.getFile(organization.id, first.id)).toBeNull();
      expect((await store.payroll.listFiles(organization.id, e.employee.id)).map((f) => f.id)).toEqual([second.id]);
      // Wrong item, wrong employee: not found.
      expect((await store.payroll.completeItemFile({ organizationId: organization.id, employeeId: e.employee.id, itemKey: 'il.nope', fileId: second.id, generation: null, userId: user.id, at: plus(3), audit: [] })).kind).toBe('not_found');
      // The attachments repository does not see it at all.
      expect(await store.attachments.getById(organization.id, second.id)).toBeNull();
      expect((await store.attachments.list(organization.id, {}, { limit: 50, cursor: null })).items).toEqual([]);
      expect(await store.attachments.softDelete(organization.id, second.id, plus(4))).toBeNull();
      expect(await store.payroll.getFile(organization.id, second.id)).not.toBeNull();
    });

    it('Confirmed needs a file; reopening goes back to Uploaded or Pending', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const e = await employee(store, organization.id, user.id);
      if (e.kind !== 'ok') throw new Error('create');
      const set = (itemKey: string, status: 'CONFIRMED' | 'NOT_APPLICABLE' | 'PENDING') => store.payroll.setItemStatus({ organizationId: organization.id, employeeId: e.employee.id, itemKey, status, userId: user.id, at: plus(10), audit: [] });
      expect((await set('il.form101', 'CONFIRMED')).kind).toBe('no_file');
      expect(await set('il.id_card', 'NOT_APPLICABLE')).toMatchObject({ kind: 'ok', item: { status: 'NOT_APPLICABLE' } });
      expect(await set('il.id_card', 'PENDING')).toMatchObject({ kind: 'ok', item: { status: 'PENDING' } });
      const f = await fileOn(store, organization.id, e.employee.id);
      await store.payroll.completeItemFile({ organizationId: organization.id, employeeId: e.employee.id, itemKey: 'il.form101', fileId: f.id, generation: null, userId: user.id, at: plus(1), audit: [] });
      expect(await set('il.form101', 'CONFIRMED')).toMatchObject({ kind: 'ok', item: { status: 'CONFIRMED' } });
      expect(await set('il.form101', 'PENDING')).toMatchObject({ kind: 'ok', item: { status: 'UPLOADED' } });
      expect((await set('il.nope', 'PENDING')).kind).toBe('not_found');
      const counts = await store.payroll.itemsOf(organization.id, [e.employee.id, randomUUID()]);
      expect(counts.get(e.employee.id)).toHaveLength(2);
    });

    it('records an ID view once per person, employee and day', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const e = await employee(store, organization.id, user.id);
      if (e.kind !== 'ok') throw new Error('create');
      const view = (at: Date, userId = user.id) =>
        store.payroll.recordIdView({ organizationId: organization.id, employeeId: e.employee.id, userId, dayStart: new Date(Math.floor(at.getTime() / DAY) * DAY), at, audit: audit(organization.id, userId, 'payroll.employee.id_viewed', e.employee.id) });
      expect(await view(T0)).toBe(true);
      expect(await view(plus(1000))).toBe(false);
      const other = await owner(store);
      expect(await view(plus(2000), other.user.id)).toBe(true);
      expect(await view(plus(DAY))).toBe(true);
    });

    it('MUT-993: a new upload link revokes the live one; revoke counts; a file through a link counts on it', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const e = await employee(store, organization.id, user.id);
      if (e.kind !== 'ok') throw new Error('create');
      const revokedAudit = audit(organization.id, user.id, 'payroll.link.revoked');
      const make = (at: Date) =>
        store.payroll.createUploadLink({ id: randomUUID(), organizationId: organization.id, employeeId: e.employee.id, tokenDigest: digest(), expiresAt: plus(14 * DAY), createdByUserId: user.id, at, audit: [audit(organization.id, user.id, 'payroll.link.created')], revokedAudit });
      const first = await make(T0);
      if (first.kind !== 'ok') throw new Error('link');
      expect(first.link).toMatchObject({ employeeId: e.employee.id, revokedAt: null, uploadsCount: 0, lastUsedAt: null, createdByUserId: user.id });
      const second = await make(plus(1000));
      if (second.kind !== 'ok') throw new Error('link');
      expect((await store.payroll.findUploadLinkByDigest(first.link.tokenDigest))?.revokedAt).not.toBeNull();
      expect((await store.payroll.currentUploadLink(organization.id, e.employee.id))?.id).toBe(second.link.id);
      const f = await fileOn(store, organization.id, e.employee.id);
      await store.payroll.completeItemFile({ organizationId: organization.id, employeeId: e.employee.id, itemKey: 'il.form101', fileId: f.id, generation: null, userId: null, at: plus(2000), audit: [], linkId: second.link.id });
      expect(await store.payroll.findUploadLinkByDigest(second.link.tokenDigest)).toMatchObject({ uploadsCount: 1, lastUsedAt: plus(2000) });
      expect(await store.payroll.revokeUploadLinks({ organizationId: organization.id, employeeId: e.employee.id, at: plus(3000), revokedAudit })).toBe(1);
      expect(await store.payroll.revokeUploadLinks({ organizationId: organization.id, employeeId: e.employee.id, at: plus(4000), revokedAudit })).toBe(0);
      expect(await store.payroll.currentUploadLink(organization.id, e.employee.id)).toBeNull();
      const revokedRows = (await store.audit.listByOrganization(organization.id, 50)).filter((r) => r.action === 'payroll.link.revoked').map((r) => r.entityId).sort();
      expect(revokedRows).toEqual([first.link.id, second.link.id].sort());
      expect((await store.payroll.createUploadLink({ id: randomUUID(), organizationId: organization.id, employeeId: randomUUID(), tokenDigest: digest(), expiresAt: plus(DAY), createdByUserId: user.id, at: T0, audit: [], revokedAudit })).kind).toBe('not_found');
      expect(await store.payroll.findUploadLinkByDigest(digest())).toBeNull();
    });

    it('payslips (MUT-994): one live per employee and month; a replacement supersedes and keeps its file; withdraw; month status; digest match', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const d1 = digest();
      const e = await employee(store, organization.id, user.id, { idNumberDigest: d1 });
      if (e.kind !== 'ok') throw new Error('create');
      const slip = async (month: string, at: Date) => {
        const id = randomUUID();
        await store.payroll.startFile({ id, organizationId: organization.id, employeeId: e.employee.id, kind: 'PAYSLIP', filename: 'slip.pdf', mimeType: 'application/pdf', sizeBytes: 100, storageKey: `org/${organization.id}/payroll/${id}`, requestId: null, at });
        const a = (action: string) => ({ ...audit(organization.id, user.id, action), entityType: 'payslip', metadata: { month } });
        return { id, result: await store.payroll.completePayslip({ organizationId: organization.id, employeeId: e.employee.id, month, fileId: id, generation: null, userId: user.id, at, uploaded: a('payroll.payslip.uploaded'), replaced: a('payroll.payslip.replaced') }) };
      };
      const first = await slip('2026-11', plus(1000));
      if (first.result.kind !== 'ok') throw new Error('first');
      expect(first.result).toMatchObject({ filed: true, replacedPayslipId: null, payslip: { id: first.id, month: '2026-11', supersededAt: null, withdrawnAt: null }, file: { status: 'READY' } });
      // Completing the same file again changes nothing.
      const again = await store.payroll.completePayslip({ organizationId: organization.id, employeeId: e.employee.id, month: '2026-11', fileId: first.id, generation: null, userId: user.id, at: plus(1500), uploaded: audit(organization.id, user.id, 'payroll.payslip.uploaded'), replaced: audit(organization.id, user.id, 'payroll.payslip.replaced') });
      expect(again).toMatchObject({ kind: 'ok', filed: false });
      const second = await slip('2026-11', plus(2000));
      if (second.result.kind !== 'ok') throw new Error('second');
      expect(second.result.replacedPayslipId).toBe(first.id);
      expect((await store.payroll.getPayslip(organization.id, first.id))?.supersededAt).toEqual(plus(2000));
      expect(await store.payroll.getFile(organization.id, first.id)).not.toBeNull();
      expect((await store.payroll.listLivePayslips(organization.id, e.employee.id)).map((r) => r.payslip.id)).toEqual([second.id]);
      const october = await slip('2026-10', plus(3000));
      expect((await store.payroll.listLivePayslips(organization.id, e.employee.id)).map((r) => r.payslip.month)).toEqual(['2026-11', '2026-10']);
      const rows = (await store.audit.listByOrganization(organization.id, 50)).filter((r) => r.action.startsWith('payroll.payslip.')).reverse();
      expect(rows.map((r) => [r.action, r.entityId])).toEqual([['payroll.payslip.uploaded', first.id], ['payroll.payslip.replaced', second.id], ['payroll.payslip.uploaded', october.id]]);
      expect(rows[1]!.metadata).toMatchObject({ replacedPayslipId: first.id });
      // A payslip file of another employee does not complete here; a document kind neither.
      expect((await store.payroll.completePayslip({ organizationId: organization.id, employeeId: randomUUID(), month: '2026-11', fileId: second.id, generation: null, userId: user.id, at: T0, uploaded: audit(organization.id, user.id, 'x'), replaced: audit(organization.id, user.id, 'x') })).kind).toBe('not_found');
      const doc = await fileOn(store, organization.id, e.employee.id);
      expect((await store.payroll.completePayslip({ organizationId: organization.id, employeeId: e.employee.id, month: '2026-11', fileId: doc.id, generation: null, userId: user.id, at: T0, uploaded: audit(organization.id, user.id, 'x'), replaced: audit(organization.id, user.id, 'x') })).kind).toBe('not_found');

      // Month status: employee started 2026-11-01, so October is not theirs; the live payslip counts in November.
      const status = await store.payroll.monthStatusOf([organization.id, randomUUID()], '2026-11', '2026-11-01', '2026-11-30');
      expect([...status.entries()]).toEqual([[organization.id, { active: 1, withPayslip: 1, paid: 0 }]]);
      expect((await store.payroll.monthStatusOf([organization.id], '2026-10', '2026-10-01', '2026-10-31')).size).toBe(0);
      expect((await store.payroll.monthStatusOf([], '2026-11', '2026-11-01', '2026-11-30')).size).toBe(0);

      // Withdraw: not live any more, counts for nothing, a second withdraw is false.
      const withdraw = () => store.payroll.withdrawPayslip({ organizationId: organization.id, employeeId: e.employee.id, payslipId: second.id, at: plus(4000), audit: { ...audit(organization.id, user.id, 'payroll.payslip.withdrawn'), entityType: 'payslip' } });
      expect(await withdraw()).toBe(true);
      expect(await withdraw()).toBe(false);
      expect((await store.payroll.getPayslip(organization.id, second.id))?.withdrawnAt).toEqual(plus(4000));
      expect((await store.payroll.monthStatusOf([organization.id], '2026-11', '2026-11-01', '2026-11-30')).get(organization.id)).toEqual({ active: 1, withPayslip: 0, paid: 0 });
      // A foreign profile reads nothing.
      expect(await store.payroll.getPayslip(randomUUID(), second.id)).toBeNull();

      // The digest match is scoped to the profile and live employees.
      expect(await store.payroll.employeesByIdDigest(organization.id, [d1, digest()])).toEqual([{ id: e.employee.id, idNumberDigest: d1 }]);
      expect(await store.payroll.employeesByIdDigest((await owner(store)).organization.id, [d1])).toEqual([]);
      expect(await store.payroll.employeesByIdDigest(organization.id, [])).toEqual([]);
    });

    it('payslips (MUT-994): two completes at once for one month leave exactly one live (the employee row serialises them)', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const e = await employee(store, organization.id, user.id);
      if (e.kind !== 'ok') throw new Error('create');
      const ids = [randomUUID(), randomUUID(), randomUUID()];
      for (const id of ids) await store.payroll.startFile({ id, organizationId: organization.id, employeeId: e.employee.id, kind: 'PAYSLIP', filename: 's.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${organization.id}/payroll/${id}`, requestId: null, at: T0 });
      const results = await Promise.all(ids.map((id, i) => store.payroll.completePayslip({ organizationId: organization.id, employeeId: e.employee.id, month: '2026-11', fileId: id, generation: null, userId: user.id, at: plus(100 + i), uploaded: audit(organization.id, user.id, 'payroll.payslip.uploaded'), replaced: audit(organization.id, user.id, 'payroll.payslip.replaced') })));
      expect(results.map((r) => r.kind)).toEqual(['ok', 'ok', 'ok']);
      const live = await store.payroll.listLivePayslips(organization.id, e.employee.id);
      expect(live).toHaveLength(1);
      expect(ids).toContain(live[0]!.payslip.id);
    });

    it('the profile purge removes every employee, item and file row; the person\'s name leaves a surviving profile', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const e = await employee(store, organization.id, user.id, { idNumberDigest: digest() });
      if (e.kind !== 'ok') throw new Error('create');
      const f = await fileOn(store, organization.id, e.employee.id);
      await store.payroll.completeItemFile({ organizationId: organization.id, employeeId: e.employee.id, itemKey: 'il.form101', fileId: f.id, generation: null, userId: user.id, at: plus(1), audit: [] });
      const link = await store.payroll.createUploadLink({ id: randomUUID(), organizationId: organization.id, employeeId: e.employee.id, tokenDigest: digest(), expiresAt: plus(DAY), createdByUserId: user.id, at: T0, audit: [], revokedAudit: audit(organization.id, user.id, 'payroll.link.revoked') });
      if (link.kind !== 'ok') throw new Error('link');
      // MUT-994: a payslip goes with the profile.
      const slipId = randomUUID();
      await store.payroll.startFile({ id: slipId, organizationId: organization.id, employeeId: e.employee.id, kind: 'PAYSLIP', filename: 's.pdf', mimeType: 'application/pdf', sizeBytes: 10, storageKey: `org/${organization.id}/payroll/${slipId}`, requestId: null, at: T0 });
      const slip = await store.payroll.completePayslip({ organizationId: organization.id, employeeId: e.employee.id, month: '2026-11', fileId: slipId, generation: null, userId: user.id, at: plus(2), uploaded: audit(organization.id, user.id, 'payroll.payslip.uploaded'), replaced: audit(organization.id, user.id, 'payroll.payslip.replaced') });
      expect(slip.kind).toBe('ok');
      const session = await store.sessions.create({ userId: user.id, tokenDigest: digest(), kind: 'cookie', at: T0, idleExpiresAt: plus(DAY), absoluteExpiresAt: plus(DAY), userAgent: null });
      await store.users.requestClosure({ userId: user.id, at: T0, deleteAfter: closureDeadline(T0), endedSubscriptionIds: [], exceptSessionId: session.id, audit: [] });
      const due = plus(GRACE_MS + 1000);
      await store.accountPurge.claim(user.id, due);
      const outcome = await store.accountPurge.purge(user.id, due);
      expect(outcome?.deleteProfileIds).toContain(organization.id);
      expect(await store.payroll.listEmployees(organization.id)).toEqual([]);
      expect(await store.payroll.listItems(organization.id, e.employee.id)).toEqual([]);
      expect(await store.payroll.getFile(organization.id, f.id)).toBeNull();
      expect(await store.payroll.listFiles(organization.id, e.employee.id)).toEqual([]);
      expect(await store.payroll.findUploadLinkByDigest(link.link.tokenDigest)).toBeNull();
      expect(await store.payroll.listLivePayslips(organization.id, e.employee.id)).toEqual([]);
      expect(await store.payroll.getPayslip(organization.id, slipId)).toBeNull();
    });

    it('the retention sweep (MUT-1147): lists by end day, claims under a re-check, purges rows and files, audits once', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const org = organization.id;
      const old = await employee(store, org, user.id, { endOn: '2018-05-31' });
      const edge = await employee(store, org, user.id, { endOn: '2019-11-06' });
      const later = await employee(store, org, user.id, { endOn: '2019-11-07' });
      const current = await employee(store, org, user.id);
      if (old.kind !== 'ok' || edge.kind !== 'ok' || later.kind !== 'ok' || current.kind !== 'ok') throw new Error('employees');
      const cutoff = '2019-11-06';

      // Listed oldest end day first, the cutoff day included, a null or later end day never.
      const listed = (await store.payroll.listPurgeable({ endedOnOrBefore: cutoff, limit: 10 })).filter((e) => e.organizationId === org);
      expect(listed.map((e) => e.id)).toEqual([old.employee.id, edge.employee.id]);
      expect((await store.payroll.listPurgeable({ endedOnOrBefore: cutoff, limit: 1 })).length).toBe(1);

      // Claiming soft-deletes (and is safe to repeat); a later end day or none is never claimed.
      const file = await fileOn(store, org, old.employee.id);
      expect(await store.payroll.listFileKeys(org, old.employee.id)).toEqual([file.storageKey]);
      expect(await store.payroll.claimForPurge({ organizationId: org, employeeId: old.employee.id, endedOnOrBefore: cutoff, at: plus(1) })).toBe(true);
      expect(await store.payroll.getEmployee(org, old.employee.id)).toBeNull();
      expect(await store.payroll.claimForPurge({ organizationId: org, employeeId: old.employee.id, endedOnOrBefore: cutoff, at: plus(2) })).toBe(true);
      expect(await store.payroll.claimForPurge({ organizationId: org, employeeId: later.employee.id, endedOnOrBefore: cutoff, at: plus(3) })).toBe(false);
      expect(await store.payroll.claimForPurge({ organizationId: org, employeeId: current.employee.id, endedOnOrBefore: cutoff, at: plus(3) })).toBe(false);

      // A re-hire that lands before the claim wins: nothing is claimed, nothing purged.
      const rehired = await store.payroll.updateEmployee({ organizationId: org, employeeId: edge.employee.id, patch: { endOn: null }, addItems: [], at: plus(4), audit: [] });
      expect(rehired.kind).toBe('ok');
      expect(await store.payroll.claimForPurge({ organizationId: org, employeeId: edge.employee.id, endedOnOrBefore: cutoff, at: plus(5) })).toBe(false);
      const purge = (employeeId: string) => store.payroll.purgeEmployee({ organizationId: org, employeeId, endedOnOrBefore: cutoff, at: plus(6), audit: { organizationId: org, actorType: 'SYSTEM', actorId: null, action: 'payroll.employee.purged', entityType: 'employee', entityId: employeeId, metadata: { retentionYears: 7 }, requestId: null } });
      expect(await purge(edge.employee.id)).toBeNull();
      expect(await purge(later.employee.id)).toBeNull();

      // Purging deletes the rows, the items and the files, writes one audit row, and a repeat does nothing.
      expect(await purge(old.employee.id)).toEqual({ files: 1, payslips: 0 });
      expect(await purge(old.employee.id)).toBeNull();
      expect(await store.payroll.listItems(org, old.employee.id)).toEqual([]);
      expect(await store.payroll.getFile(org, file.id)).toBeNull();
      expect(await store.payroll.listFileKeys(org, old.employee.id)).toEqual([]);
      expect((await store.audit.listByOrganization(org, 100)).filter((e) => e.action === 'payroll.employee.purged').map((e) => e.entityId)).toEqual([old.employee.id]);
      expect(await store.payroll.getEmployee(org, edge.employee.id)).not.toBeNull();
      expect(await store.payroll.listItems(org, later.employee.id)).not.toEqual([]);
    });
    it('a payslip proves a salary expense (MUT-1575): candidates, one live payslip per expense, replacement inherits, paid, desk, Needs receipt', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const org = organization.id;
      const e = await employee(store, org, user.id);
      if (e.kind !== 'ok') throw new Error('create');
      const salaries = await store.expenseCategories.create(org, { name: 'Salaries', color: null }, T0);
      const rent = await store.expenseCategories.create(org, { name: 'Office Rent', color: null }, T0);
      const expense = async (categoryId: string, occurredOn: string, amountMinor: bigint, over: { paidWith?: 'CASH' | null; currency?: string } = {}) =>
        store.expenses.create({ organizationId: org, occurredOn: occurredOn as never, amountMinor, currency: over.currency ?? 'ILS', title: null, vendor: null, categoryId, customerId: null, projectId: null, notes: null, createdByUserId: user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null, ...(over.paidWith ? { paidWith: over.paidWith } : {}) }, T0);
      const slip = async (month: string, at: Date) => {
        const id = randomUUID();
        await store.payroll.startFile({ id, organizationId: org, employeeId: e.employee.id, kind: 'PAYSLIP', filename: 'slip.pdf', mimeType: 'application/pdf', sizeBytes: 100, storageKey: `org/${org}/payroll/${id}`, requestId: null, at });
        const a = (action: string) => ({ ...audit(org, user.id, action), entityType: 'payslip', metadata: { month } });
        const result = await store.payroll.completePayslip({ organizationId: org, employeeId: e.employee.id, month, fileId: id, generation: null, userId: user.id, at, uploaded: a('payroll.payslip.uploaded'), replaced: a('payroll.payslip.replaced') });
        if (result.kind !== 'ok') throw new Error('slip');
        return id;
      };
      const link = (payslipId: string, expenseId: string) => store.payroll.linkPayslipExpense({ organizationId: org, employeeId: e.employee.id, payslipId, expenseId, at: plus(10), audit: { ...audit(org, user.id, 'payroll.payslip.expense_linked'), entityType: 'payslip' } });

      const mine = await expense(salaries.id, '2026-11-28', 725000n);
      const nextMonth = await expense(salaries.id, '2026-12-03', 725000n);
      await expense(salaries.id, '2026-11-28', 725001n);
      await expense(salaries.id, '2026-11-28', 725000n, { currency: 'USD' });
      await expense(rent.id, '2026-11-28', 725000n);
      await expense(salaries.id, '2027-01-02', 725000n);
      // Candidates: the Salaries category only, the same amount and currency, the payslip month or the next, oldest first.
      expect((await store.payroll.salaryCandidates(org, { currency: 'ILS', amountMinor: 725000n, month: '2026-11' })).map((c) => c.id)).toEqual([mine.id, nextMonth.id]);
      expect(await store.payroll.salaryCandidates(org, { currency: 'ILS', amountMinor: 1n, month: '2026-11' })).toEqual([]);
      // R16's read: every Salaries expense in the range with no live payslip, newest first.
      expect((await store.payroll.salariesWithoutPayslip(org, { from: '2026-11-01' as never, to: '2026-12-31' as never })).length).toBe(4);

      const first = await slip('2026-11', plus(1000));
      expect(await link(first, randomUUID())).toEqual({ kind: 'expense_not_found' });
      expect(await link(randomUUID(), mine.id)).toEqual({ kind: 'not_found' });
      const linked = await link(first, mine.id);
      expect(linked).toMatchObject({ kind: 'ok', payslip: { id: first, expenseId: mine.id } });
      // The same pair again changes nothing; another expense for this payslip, or this expense for another payslip, is refused.
      expect(await link(first, mine.id)).toMatchObject({ kind: 'ok' });
      expect(await link(first, nextMonth.id)).toEqual({ kind: 'linked_elsewhere' });
      const october = await slip('2026-10', plus(2000));
      expect(await link(october, mine.id)).toEqual({ kind: 'linked_elsewhere' });
      // A proved expense is no candidate and no R16 row; the payslip view says unpaid, then paid.
      expect((await store.payroll.salaryCandidates(org, { currency: 'ILS', amountMinor: 725000n, month: '2026-11' })).map((c) => c.id)).toEqual([nextMonth.id]);
      expect((await store.payroll.salariesWithoutPayslip(org, { from: '2026-11-01' as never, to: '2026-12-31' as never })).map((c) => c.id)).not.toContain(mine.id);
      expect((await store.payroll.listLivePayslips(org, e.employee.id)).find((r) => r.payslip.id === first)?.salary).toEqual({ expenseId: mine.id, paid: false });
      const desk = async () => (await store.payroll.monthStatusOf([org], '2026-11', '2026-11-01' as never, '2026-11-30' as never)).get(org);
      expect(await desk()).toEqual({ active: 1, withPayslip: 1, paid: 0 });
      const paidAnswer = await store.expenses.setPaidWith(org, mine.id, 1, 'CASH', plus(20));
      expect(paidAnswer.kind).toBe('updated');
      expect((await store.payroll.listLivePayslips(org, e.employee.id)).find((r) => r.payslip.id === first)?.salary).toEqual({ expenseId: mine.id, paid: true });
      expect(await desk()).toEqual({ active: 1, withPayslip: 1, paid: 1 });
      // Needs receipt never lists an expense a live payslip proves.
      expect(await store.expenses.needsReceiptIds(org, {})).not.toContain(mine.id);
      expect(await store.expenses.needsReceiptIds(org, {})).toContain(nextMonth.id);

      // A replacement proves the same expense; the earlier row gives the link up (one live payslip per expense).
      const replacement = await slip('2026-11', plus(3000));
      expect((await store.payroll.getPayslip(org, first))?.expenseId).toBeNull();
      expect((await store.payroll.getPayslip(org, replacement))?.expenseId).toBe(mine.id);
      // Withdrawn: the expense is asked about again.
      expect(await store.payroll.withdrawPayslip({ organizationId: org, employeeId: e.employee.id, payslipId: replacement, at: plus(4000), audit: { ...audit(org, user.id, 'payroll.payslip.withdrawn'), entityType: 'payslip' } })).toBe(true);
      expect((await store.payroll.salariesWithoutPayslip(org, { from: '2026-11-01' as never, to: '2026-12-31' as never })).map((c) => c.id)).toContain(mine.id);
      // Another profile's expense never links.
      const stranger = await owner(store);
      const foreignSalaries = await store.expenseCategories.create(stranger.organization.id, { name: 'Salaries', color: null }, T0);
      const foreign = await store.expenses.create({ organizationId: stranger.organization.id, occurredOn: '2026-11-28' as never, amountMinor: 725000n, currency: 'ILS', title: null, vendor: null, categoryId: foreignSalaries.id, customerId: null, projectId: null, notes: null, createdByUserId: stranger.user.id, vatTreatment: null, vatRateBasisPoints: null, netMinor: null, vatMinor: null, allocationNumber: null }, T0);
      expect(await link(october, foreign.id)).toEqual({ kind: 'expense_not_found' });
    });
  });
}
