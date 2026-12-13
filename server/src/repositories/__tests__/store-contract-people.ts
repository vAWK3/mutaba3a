import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import type { AuditEventInput, CreateUserInput, LedgerStore } from '../ports.js';

/**
 * MUT-1882 storage contract (ADR-543, Mthool ADR 0001): the people directory beside payroll. Both read the same rows
 * (payroll's employee id is the directory id, so payslips never change); the directory holds no job title; every change
 * lands in the feed in its own transaction, whichever door made it; an ID number is unique per business; the feed
 * carries ids and a type only. Run against the memory store and Postgres.
 */
export function describeLedgerStorePeopleContract(name: string, makeStore: () => Promise<LedgerStore>): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 13, 9, 0, 0));
  const digest = () => `${unique()}${unique()}${unique()}`.padEnd(64, '0').slice(0, 64);
  const userInput = (): CreateUserInput => ({
    email: `people-${unique()}@studio.ps`,
    displayName: 'Samer Haddad',
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });
  const noId = { idNumberSealed: null, idNumberDigest: null, idNumberLast4: null };
  const audit = (organizationId: string, action: string): AuditEventInput => ({ organizationId, actorType: 'API_KEY', actorId: randomUUID(), action, entityType: 'employee', entityId: null, metadata: {}, requestId: null });

  async function business(store: LedgerStore) {
    const { user } = await store.users.create(userInput());
    const created = await store.organizations.createOwned(user.id, { name: 'Studio', slug: `p-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem', profileType: 'BUSINESS', at: T0 }, 6, { actorId: user.id, requestId: null });
    if (created.kind !== 'created') throw new Error('cap');
    return { user, organizationId: created.organization.id };
  }
  const newOne = (organizationId: string, over: Record<string, unknown> = {}) => ({
    organizationId,
    firstName: 'Lina',
    lastName: 'Khoury',
    ...noId,
    startOn: '2026-11-01',
    endOn: null,
    jurisdiction: 'IL',
    linkedUserId: null,
    createdByUserId: null,
    at: T0,
    audit: [audit(organizationId, 'people.employee.created')],
    ...over,
  });

  describe(`${name} LedgerStore people directory contract`, () => {
    it('creates an employee, reads it back, and records employee.created with ids only', async () => {
      const store = await makeStore();
      const { organizationId } = await business(store);
      const created = await store.directory.create(newOne(organizationId));
      expect(created.kind).toBe('ok');
      if (created.kind !== 'ok') return;
      expect(created.employee).toMatchObject({ organizationId, firstName: 'Lina', lastName: 'Khoury', startOn: '2026-11-01', endOn: null, jurisdiction: 'IL', linkedUserId: null });
      expect('position' in created.employee).toBe(false);
      expect(await store.directory.get(organizationId, created.employee.id)).toMatchObject({ id: created.employee.id });
      const events = await store.directory.listEvents(organizationId, { afterSeq: 0, limit: 10 });
      expect(events).toHaveLength(1);
      expect(Object.keys(events[0]!).sort()).toEqual(['employeeId', 'occurredAt', 'organizationId', 'seq', 'type']);
      expect(events[0]).toMatchObject({ employeeId: created.employee.id, type: 'EMPLOYEE_CREATED' });
    });

    it('shares its rows with payroll: the same id, the job title payroll’s alone', async () => {
      const store = await makeStore();
      const { user, organizationId } = await business(store);
      const viaPayroll = await store.payroll.createEmployee({ ...newOne(organizationId), position: 'Paralegal', createdByUserId: user.id, items: [], audit: [audit(organizationId, 'payroll.employee.created')] });
      if (viaPayroll.kind !== 'ok') throw new Error('create');
      const seen = await store.directory.get(organizationId, viaPayroll.employee.id);
      expect(seen).toMatchObject({ id: viaPayroll.employee.id, firstName: 'Lina' });
      expect('position' in (seen ?? {})).toBe(false);
      const viaDirectory = await store.directory.create(newOne(organizationId, { firstName: 'Omar' }));
      if (viaDirectory.kind !== 'ok') throw new Error('create');
      const payrollView = await store.payroll.getEmployee(organizationId, viaDirectory.employee.id);
      expect(payrollView).toMatchObject({ firstName: 'Omar', position: null });
      expect((await store.payroll.getEmployee(organizationId, viaPayroll.employee.id))?.position).toBe('Paralegal');
      const events = await store.directory.listEvents(organizationId, { afterSeq: 0, limit: 10 });
      expect(events.map((e) => e.type)).toEqual(['EMPLOYEE_CREATED', 'EMPLOYEE_CREATED']);
    });

    it('records employee.ended the first time an end day is set, employee.updated for other edits, nothing for no change', async () => {
      const store = await makeStore();
      const { organizationId } = await business(store);
      const created = await store.directory.create(newOne(organizationId));
      if (created.kind !== 'ok') throw new Error('create');
      const id = created.employee.id;
      await store.directory.update({ organizationId, employeeId: id, patch: { lastName: 'Haddad' }, at: T0, audit: [] });
      await store.directory.update({ organizationId, employeeId: id, patch: { endOn: '2026-12-01' }, at: T0, audit: [] });
      await store.directory.update({ organizationId, employeeId: id, patch: { endOn: '2026-12-15' }, at: T0, audit: [] });
      await store.directory.update({ organizationId, employeeId: id, patch: {}, at: T0, audit: [] });
      expect((await store.directory.listEvents(organizationId, { afterSeq: 0, limit: 10 })).map((e) => e.type)).toEqual(['EMPLOYEE_CREATED', 'EMPLOYEE_UPDATED', 'EMPLOYEE_ENDED', 'EMPLOYEE_UPDATED']);
    });

    it('records payroll’s own changes in the feed, and not a job-title-only edit', async () => {
      const store = await makeStore();
      const { user, organizationId } = await business(store);
      const created = await store.payroll.createEmployee({ ...newOne(organizationId), position: null, createdByUserId: user.id, items: [], audit: [audit(organizationId, 'payroll.employee.created')] });
      if (created.kind !== 'ok') throw new Error('create');
      const id = created.employee.id;
      await store.payroll.updateEmployee({ organizationId, employeeId: id, patch: { position: 'Partner' }, addItems: [], at: T0, audit: [] });
      await store.payroll.updateEmployee({ organizationId, employeeId: id, patch: { endOn: '2026-12-01' }, addItems: [], at: T0, audit: [] });
      await store.payroll.deleteEmployee({ organizationId, employeeId: id, at: T0, audit: [] });
      expect((await store.directory.listEvents(organizationId, { afterSeq: 0, limit: 10 })).map((e) => e.type)).toEqual(['EMPLOYEE_CREATED', 'EMPLOYEE_ENDED', 'EMPLOYEE_ENDED']);
    });

    it('keeps an ID number unique per business, and lets another business use it', async () => {
      const store = await makeStore();
      const a = await business(store);
      const b = await business(store);
      const d = digest();
      const withId = { idNumberSealed: 'v1.sealed', idNumberDigest: d, idNumberLast4: '6782' };
      expect((await store.directory.create(newOne(a.organizationId, withId))).kind).toBe('ok');
      expect((await store.directory.create(newOne(a.organizationId, withId))).kind).toBe('duplicate_id');
      expect((await store.directory.create(newOne(b.organizationId, withId))).kind).toBe('ok');
      expect((await store.directory.create(newOne(a.organizationId))).kind).toBe('ok');
      expect((await store.directory.create(newOne(a.organizationId))).kind).toBe('ok');
    });

    it('pages by id, scoped to the business, and hides deleted employees', async () => {
      const store = await makeStore();
      const a = await business(store);
      const b = await business(store);
      const ids: string[] = [];
      for (let i = 0; i < 3; i += 1) {
        const r = await store.directory.create(newOne(a.organizationId, { firstName: `E${i}` }));
        if (r.kind === 'ok') ids.push(r.employee.id);
      }
      await store.directory.create(newOne(b.organizationId));
      const first = await store.directory.list(a.organizationId, { limit: 2, afterId: null });
      expect(first.map((e) => e.id)).toEqual([...ids].sort().slice(0, 2));
      const rest = await store.directory.list(a.organizationId, { limit: 2, afterId: first[1]!.id });
      expect(rest.map((e) => e.id)).toEqual([...ids].sort().slice(2));
      await store.payroll.deleteEmployee({ organizationId: a.organizationId, employeeId: ids[0]!, at: T0, audit: [] });
      expect((await store.directory.list(a.organizationId, { limit: 10, afterId: null })).map((e) => e.id)).not.toContain(ids[0]);
      expect(await store.directory.get(b.organizationId, ids[1]!)).toBeNull();
      expect(await store.directory.listEvents(b.organizationId, { afterSeq: 0, limit: 10 })).toHaveLength(1);
    });

    it('orders the feed by seq and continues after a seq', async () => {
      const store = await makeStore();
      const { organizationId } = await business(store);
      for (let i = 0; i < 3; i += 1) await store.directory.create(newOne(organizationId, { firstName: `E${i}` }));
      const all = await store.directory.listEvents(organizationId, { afterSeq: 0, limit: 10 });
      expect(all.map((e) => e.seq)).toEqual([...all.map((e) => e.seq)].sort((x, y) => x - y));
      const after = await store.directory.listEvents(organizationId, { afterSeq: all[0]!.seq, limit: 10 });
      expect(after.map((e) => e.seq)).toEqual(all.slice(1).map((e) => e.seq));
    });

    it('stores the linked account and clears it with the person', async () => {
      const store = await makeStore();
      const { user, organizationId } = await business(store);
      const created = await store.directory.create(newOne(organizationId, { linkedUserId: user.id }));
      if (created.kind !== 'ok') throw new Error('create');
      expect(created.employee.linkedUserId).toBe(user.id);
      const unlinked = await store.directory.update({ organizationId, employeeId: created.employee.id, patch: { linkedUserId: null }, at: T0, audit: [] });
      expect(unlinked.kind === 'ok' && unlinked.employee.linkedUserId).toBeNull();
    });
  });
}
