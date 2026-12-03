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

    it('the profile purge removes every employee, item and file row; the person\'s name leaves a surviving profile', async () => {
      const store = await makeStore();
      const { user, organization } = await owner(store);
      const e = await employee(store, organization.id, user.id, { idNumberDigest: digest() });
      if (e.kind !== 'ok') throw new Error('create');
      const f = await fileOn(store, organization.id, e.employee.id);
      await store.payroll.completeItemFile({ organizationId: organization.id, employeeId: e.employee.id, itemKey: 'il.form101', fileId: f.id, generation: null, userId: user.id, at: plus(1), audit: [] });
      const link = await store.payroll.createUploadLink({ id: randomUUID(), organizationId: organization.id, employeeId: e.employee.id, tokenDigest: digest(), expiresAt: plus(DAY), createdByUserId: user.id, at: T0, audit: [], revokedAudit: audit(organization.id, user.id, 'payroll.link.revoked') });
      if (link.kind !== 'ok') throw new Error('link');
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
    });
  });
}
