import { randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { payrollAccountantIds, payrollClientsOf, payrollGrantOf } from '../../payroll/access.js';
import { fileableGrants, mayReadHours } from '../../payroll/hours/readers.js';
import type { LedgerStore, MembershipRole } from '../../repositories/ports.js';
import { FORM_101_EMPLOYER_ENDPOINTS } from '../../routes/payroll-form101.js';
import { PAYROLL_ENDPOINTS } from '../../routes/payroll.js';
import { ADMIN, businessOf, json, person, read, type Loose, type Person } from './accountants.js';
import { addEmployee, call, clientBase, coOwnerOf, ownerBase, TEST_VAULT } from './payroll.js';
import { giveAccess, hoursHarness, type HoursHarness } from './payroll-hours.js';

/** MUT-2574 (ADR-395 d2): in an accountant's office, staff open clients' payroll only while an owner lets them. Both stores. */

const auditOf = (organizationId: string, actorId: string, entityId: string) => ({ organizationId, actorType: 'USER' as const, actorId, action: 'member.role_changed', entityType: 'user', entityId, requestId: null });

/** A valid body per write route, so a refusal is the door's and not the body's. */
const BODY: Readonly<Record<string, unknown>> = {
  'POST /employees': { firstName: 'New', lastName: 'Person', startOn: '2026-11-01' },
  'PATCH /employees/:employeeId': { position: 'Clerk' },
  'PATCH /employees/:employeeId/items/:itemKey': { status: 'CONFIRMED' },
  'POST /employees/:employeeId/items/:itemKey/uploads': { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 },
  'POST /employees/:employeeId/items/:itemKey/uploads/:fileId/complete': {},
  'POST /employees/:employeeId/payslips': { month: '2026-11', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 },
  'POST /employees/:employeeId/payslips/:payslipId/complete': { month: '2026-11' },
  'PUT /employees/:employeeId/payslips/:payslipId/expense': { expenseId: '00000000-0000-4000-8000-000000000000' },
  'POST /match-ids': { candidates: ['123456782'] },
  'POST /employees/:employeeId/form-101/invitations': { taxYear: 2026, contact: '0521234567' },
  'POST /employees/:employeeId/form-101/versions/:versionId/accept': {},
  'POST /employees/:employeeId/form-101/versions/:versionId/reject': { reason: 'No' },
};
const QUERY: Readonly<Record<string, string>> = {
  'GET /hours': '?month=2026-11',
  'GET /employees/:employeeId/form-101/invitations': '?taxYear=2026',
  'DELETE /employees/:employeeId/form-101/invitations': '?taxYear=2026',
  'GET /employees/:employeeId/form-101': '?taxYear=2026',
  'GET /employees/:employeeId/form-101/versions/:versionId/pdf': '?file=to-sign',
};

export function describeOfficePayroll(name: string, makeStore: () => LedgerStore | null): void {
  // No client identity: on Postgres a run with R9 (business type not answered) can't be stored, its action is longer than the column.
  const harness = (over: Parameters<typeof hoursHarness>[1] = {}) => hoursHarness(makeStore(), { accountantOffice: true, booksCheck: { fx: null }, payroll: { vault: TEST_VAULT, form101: true }, clientIdentity: null, ...over });

  /** An accountant's office over the given client. */
  async function officeOver(h: HoursHarness, owner: Person, profileId: string, officeName: string) {
    const head = await giveAccess(h, owner, profileId);
    const officeId = await businessOf(h, head, officeName);
    expect(await h.store.accountantGrants.adoptOffice({ accountantUserId: head.userId, organizationId: officeId, at: h.now() })).toBe(true);
    await h.store.features.grant({ userId: head.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
    const grant = (await h.store.accountantGrants.findActive(head.userId, profileId))!;
    return { head, officeId, grantId: grant.id };
  }

  async function world(over: Parameters<typeof harness>[0] = {}) {
    const h = harness(over);
    const owner = await person(h, { displayName: 'Samer Haddad' });
    const profileId = await businessOf(h, owner);
    const employeeId = (await addEmployee(h, owner.auth, ownerBase(profileId))).id as string;
    const { head, officeId, grantId } = await officeOver(h, owner, profileId, 'Khoury Accounting');

    const setRole = async (userId: string, role: MembershipRole, office = officeId, by = head) =>
      expect((await h.store.memberships.setRole({ organizationId: office, userId, role, at: h.now(), audit: auditOf(office, by.userId, userId) })).kind).toBe('updated');
    const join = async (p: Person, office = officeId) => expect((await h.store.memberships.grant(p.userId, office, h.now())).membership.role).toBe('BOOKKEEPER');
    const manage = async (userId: string | null, client = profileId, by = head) => expect((await h.app.request(`/v1/clients/${client}/manager`, json({ managerUserId: userId }, by.auth, 'PUT'))).status).toBe(200);
    const scope = (by: Person, userId: string, body: unknown) => h.app.request(`/v1/accountant-office/members/${userId}/scope`, json(body, by.auth, 'PUT'));
    const payroll = async (userId: string, on: boolean, by = head) => {
      const res = await scope(by, userId, { payroll: on });
      expect(res.status, await res.clone().text()).toBe(200);
      return read(res);
    };
    const list = async (p: Person, client = profileId) => (await call(h, 'GET', `${clientBase(client)}/employees`, p.auth)).status;
    const features = async (p: Person) => (await read(await h.app.request('/v1/me', { headers: p.auth }))).user.features as string[];
    const month = async (p: Person) => (await read(await h.app.request('/v1/clients/payroll/month-status?month=2026-11', { headers: p.auth }))).items as Loose[];
    const org = async () => (await h.store.organizations.getById(profileId))!;

    const staff = await person(h, { displayName: 'Omar Staff' });
    await join(staff);
    await manage(staff.userId);
    return { h, owner, profileId, employeeId, head, officeId, grantId, staff, setRole, join, manage, scope, payroll, list, features, month, org };
  }

  describe(`${name}: staff and clients' payroll (MUT-2574)`, () => {
    it('off by default: every route of the client door is the 404 a stranger gets, the submitter’s too', async () => {
      const w = await world();
      const submitter = await person(w.h);
      await w.join(submitter);
      await w.setRole(submitter.userId, 'SUBMITTER');
      const stranger = await person(w.h);
      // The books themselves are open to the staff member: only payroll is not.
      expect((await w.h.app.request('/v1/expenses', { headers: w.staff.on(w.profileId) })).status).toBe(200);
      const id = randomUUID();
      const routes = [...PAYROLL_ENDPOINTS, ...FORM_101_EMPLOYER_ENDPOINTS].filter((r) => r.includes(' /v1/clients/:profileId/payroll'));
      expect(routes.length).toBeGreaterThanOrEqual(30);
      for (const route of routes) {
        const [method, path] = route.split(' ') as [string, string];
        const key = `${method} ${path.replace('/v1/clients/:profileId/payroll', '')}`;
        const url = `${path.replace(':profileId', w.profileId).replace(':employeeId', w.employeeId).replace(':itemKey', 'il.form101').replace(/:(fileId|payslipId|versionId|attachmentId)/g, id)}${QUERY[key] ?? ''}`;
        const ask = (p: Person) =>
          key.endsWith('/signed') ? w.h.app.request(url, { method, headers: { ...p.auth, 'content-type': 'application/pdf' }, body: Buffer.from('%PDF-1.7') }) : call(w.h, method, url, p.auth, BODY[key]);
        const asStranger = { ...(await read(await ask(stranger))).error, requestId: null };
        for (const p of [w.staff, submitter]) {
          const res = await ask(p);
          const error = { ...(await read(res)).error, requestId: null };
          expect({ route, status: res.status, error }).toEqual({ route, status: 404, error: asStranger });
        }
      }
      expect((await w.h.store.payroll.listEmployees(w.profileId)).map((e) => e.id)).toEqual([w.employeeId]);
    });

    it('off: no payroll in Me, no client in the month’s payslips, no push, no hours; the office’s owners are unchanged', async () => {
      const w = await world();
      const partner = await coOwnerOf(w.h, w.officeId);
      expect(await w.features(w.staff)).not.toEqual(expect.arrayContaining(['payroll']));
      expect(await w.features(w.staff)).not.toEqual(expect.arrayContaining(['form_101']));
      expect(await w.month(w.staff)).toEqual([]);
      expect((await payrollAccountantIds(w.h.store, await w.org(), true)).sort()).toEqual([w.head.userId, partner.userId].sort());
      expect(await mayReadHours(w.h.store, w.staff.userId, await w.org(), w.grantId, true)).toBe(false);
      for (const p of [w.head, partner]) {
        expect(await w.list(p)).toBe(200);
        expect(await w.features(p)).toEqual(expect.arrayContaining(['payroll', 'form_101']));
        expect(await w.month(p)).toEqual([expect.objectContaining({ profileId: w.profileId, active: 1 })]);
      }
    });

    it('on: everything for the clients they work; off again: gone on the next request', async () => {
      const w = await world();
      expect(await w.payroll(w.staff.userId, true)).toEqual({ userId: w.staff.userId, allClients: false, payroll: true });
      expect(await w.list(w.staff)).toBe(200);
      const base = clientBase(w.profileId);
      for (const path of [`/employees/${w.employeeId}`, `/employees/${w.employeeId}/payslips`, `/employees/${w.employeeId}/form-101?taxYear=2026`, '/form-101/queue']) expect(`${path} ${(await call(w.h, 'GET', `${base}${path}`, w.staff.auth)).status}`).toBe(`${path} 200`);
      expect(await w.features(w.staff)).toEqual(expect.arrayContaining(['payroll', 'form_101']));
      expect(await w.month(w.staff)).toEqual([expect.objectContaining({ profileId: w.profileId, active: 1 })]);
      expect(await payrollAccountantIds(w.h.store, await w.org(), true)).toContain(w.staff.userId);
      expect(await mayReadHours(w.h.store, w.staff.userId, await w.org(), w.grantId, true)).toBe(true);

      await w.payroll(w.staff.userId, false);
      expect(await w.list(w.staff)).toBe(404);
      expect(await w.features(w.staff)).not.toEqual(expect.arrayContaining(['payroll']));
      expect(await w.month(w.staff)).toEqual([]);
      expect(await payrollAccountantIds(w.h.store, await w.org(), true)).not.toContain(w.staff.userId);
      expect(await mayReadHours(w.h.store, w.staff.userId, await w.org(), w.grantId, true)).toBe(false);
    });

    it('on opens no client outside their desk scope; the desk and the door always agree', async () => {
      const w = await world();
      const second = await businessOf(w.h, w.owner, 'Second Studio');
      await giveAccess(w.h, w.owner, second, w.head);
      expect(await w.h.store.accountantGrants.adoptOffice({ accountantUserId: w.head.userId, organizationId: w.officeId, at: w.h.now() })).toBe(true);
      const agree = async (expected: string[]) => {
        const listed = ((await read(await w.h.app.request('/v1/clients', { headers: w.staff.auth }))).items as Loose[]).map((r) => r.profileId as string);
        expect((await payrollClientsOf(w.h.store, w.staff.userId, listed, true)).sort()).toEqual([...expected].sort());
        for (const id of [w.profileId, second]) expect((await payrollGrantOf(w.h.store, w.staff.userId, id, true)) !== null).toBe(expected.includes(id));
      };
      await agree([]);
      await w.payroll(w.staff.userId, true);
      await agree([w.profileId]);
      expect(await w.list(w.staff, second)).toBe(404);
      expect((await w.scope(w.head, w.staff.userId, { allClients: true })).status).toBe(200);
      await agree([w.profileId, second]);
      // Changing one switch leaves the other.
      expect(await read(await w.scope(w.head, w.staff.userId, { allClients: false }))).toEqual({ userId: w.staff.userId, allClients: false, payroll: true });
      await w.manage(null);
      await agree([]);
    });

    it('a submitter never, even with the switch left on in the data; a change of role or leaving turns it off for good', async () => {
      const w = await world();
      await w.payroll(w.staff.userId, true);
      await w.setRole(w.staff.userId, 'SUBMITTER');
      expect(await w.h.store.clientRecords.payrollAllowed(w.officeId, w.staff.userId)).toBe(false);
      await w.h.store.clientRecords.setPayrollAllowed(w.officeId, w.staff.userId, true, w.h.now());
      await w.h.store.clientRecords.setAllClients(w.officeId, w.staff.userId, true, w.h.now());
      expect(await w.list(w.staff)).toBe(404);
      expect(await payrollAccountantIds(w.h.store, await w.org(), true)).toEqual([w.head.userId]);
      await w.setRole(w.staff.userId, 'BOOKKEEPER');
      expect(await w.list(w.staff)).toBe(404);
      await w.payroll(w.staff.userId, true);
      expect(await w.list(w.staff)).toBe(200);
      // Made an owner and then staff again.
      await w.setRole(w.staff.userId, 'OWNER');
      expect(await w.list(w.staff)).toBe(200);
      await w.setRole(w.staff.userId, 'BOOKKEEPER');
      expect(await w.list(w.staff)).toBe(404);
      await w.payroll(w.staff.userId, true);
      expect(await w.h.store.memberships.revoke(w.staff.userId, w.officeId)).toBe(true);
      expect(await w.list(w.staff)).toBe(404);
      await w.join(w.staff);
      await w.manage(w.staff.userId);
      expect(await w.list(w.staff)).toBe(404);
    });

    it('two offices with the same client: each decides for its own people only', async () => {
      const w = await world();
      const b = await officeOver(w.h, w.owner, w.profileId, 'Second Office');
      const other = await person(w.h);
      await w.join(other, b.officeId);
      await w.manage(other.userId, w.profileId, b.head);
      await w.payroll(other.userId, true, b.head);
      expect(await w.list(other)).toBe(200);
      expect(await w.list(w.staff)).toBe(404);
      const reads = async (p: Person) => [await mayReadHours(w.h.store, p.userId, await w.org(), w.grantId, true), await mayReadHours(w.h.store, p.userId, await w.org(), b.grantId, true)];
      expect(await reads(other)).toEqual([false, true]);
      expect(await reads(w.head)).toEqual([true, false]);
      expect(await reads(b.head)).toEqual([false, true]);
      // Someone who works in both opens payroll through the one that lets them, and only through it.
      await w.join(other, w.officeId);
      await w.manage(other.userId, w.profileId, w.head);
      expect(await w.list(other)).toBe(200);
      expect(await reads(other)).toEqual([false, true]);
      // The first office's owner can't change the second's.
      await w.payroll(other.userId, false, w.head);
      expect(await w.list(other)).toBe(200);
      await w.payroll(other.userId, false, b.head);
      expect(await w.list(other)).toBe(404);
    });

    it('a month can be filed only to an access where somebody may open payroll', async () => {
      const w = await world();
      const ids = async () => (await fileableGrants(w.h.store, await w.org(), true)).map((g) => g.id);
      expect(await ids()).toEqual([w.grantId]);
      // The office's owner becomes a co-owner of the business: they may not read its hours, so it is down to the staff.
      expect((await w.h.store.memberships.grantOwner(w.head.userId, w.profileId, w.h.now(), 5, { ...auditOf(w.profileId, 'test', w.head.userId), action: 'membership.granted' })).kind).toBe('granted');
      expect(await ids()).toEqual([]);
      await w.payroll(w.staff.userId, true);
      expect(await ids()).toEqual([w.grantId]);
      await w.payroll(w.staff.userId, false);
      expect(await ids()).toEqual([]);
    });

    it('an accountant with no office is unchanged, also one who is staff in somebody’s office', async () => {
      const w = await world();
      const alone = await giveAccess(w.h, w.owner, w.profileId);
      expect(await w.list(alone)).toBe(200);
      expect(await w.features(alone)).toEqual(expect.arrayContaining(['payroll']));
      expect(await w.month(alone)).toHaveLength(1);
      expect(await payrollAccountantIds(w.h.store, await w.org(), true)).toContain(alone.userId);
      await w.join(alone);
      expect(await w.list(alone)).toBe(200);
      expect(await w.month(alone)).toEqual([expect.objectContaining({ profileId: w.profileId })]);
    });

    it('with ACCOUNTANT_OFFICE off, the person who accepted opens payroll as before and nobody else does', async () => {
      const w = await world();
      const off = hoursHarness(w.h.store, { accountantOffice: false, payroll: { vault: TEST_VAULT, form101: true } });
      expect((await call(off, 'GET', `${clientBase(w.profileId)}/employees`, w.head.auth)).status).toBe(200);
      expect((await call(off, 'GET', `${clientBase(w.profileId)}/employees`, w.staff.auth)).status).toBe(404);
      expect(await payrollAccountantIds(w.h.store, await w.org(), false)).toEqual([w.head.userId]);
    });

    it('only an owner of the office switches it, only for staff; each change is audited with ids, once', async () => {
      const w = await world();
      expect((await w.scope(w.staff, w.staff.userId, { payroll: true })).status).toBe(403);
      expect((await w.scope(w.owner, w.staff.userId, { payroll: true })).status).toBe(404);
      expect((await w.scope(w.head, w.head.userId, { payroll: true })).status).toBe(422);
      expect((await w.scope(w.head, w.staff.userId, {})).status).toBe(422);
      const submitter = await person(w.h);
      await w.join(submitter);
      await w.setRole(submitter.userId, 'SUBMITTER');
      expect((await w.scope(w.head, submitter.userId, { payroll: true })).status).toBe(422);
      await w.payroll(w.staff.userId, true);
      await w.payroll(w.staff.userId, true);
      await w.payroll(w.staff.userId, false);
      const rows = (await w.h.store.audit.listByOrganization(w.officeId, 200)).filter((e) => e.action === 'office.member_payroll_changed');
      expect(rows.map((e) => [e.actorId, e.entityId, e.metadata]).sort((x, y) => Number((x[2] as Loose).payroll) - Number((y[2] as Loose).payroll))).toEqual([
        [w.head.userId, w.officeId, { userId: w.staff.userId, payroll: false }],
        [w.head.userId, w.officeId, { userId: w.staff.userId, payroll: true }],
      ]);
      expect((await w.h.store.audit.listByOrganization(w.profileId, 200)).filter((e) => e.action.startsWith('office.'))).toEqual([]);
    });

    it('the office’s owner reads each staff member’s switch with the members; staff and other profiles don’t', async () => {
      const w = await world();
      await w.payroll(w.staff.userId, true);
      const members = async (p: Person, profileId: string) => Object.fromEntries(((await read(await w.h.app.request('/v1/members', { headers: p.on(profileId) }))).items as Loose[]).map((m) => [m.userId, m.clientPayroll]));
      expect(await members(w.head, w.officeId)).toEqual({ [w.head.userId]: undefined, [w.staff.userId]: true });
      expect(await members(w.staff, w.officeId)).toEqual({ [w.head.userId]: undefined, [w.staff.userId]: undefined });
      expect(await members(w.owner, w.profileId)).toEqual({ [w.owner.userId]: undefined });
    });

    it('the client’s books check names no employee and counts none to staff without it', async () => {
      const w = await world();
      expect((await w.h.app.request('/admin/v1/billing/grants', json({ userId: w.owner.userId, tier: 'BUSINESS', reason: 'MUT-2574 test' }, ADMIN))).status).toBe(201);
      expect((await w.h.app.request('/v1/books-check/runs', { method: 'POST', headers: w.owner.on(w.profileId) })).status).toBe(201);
      const latest = async (p: Person) => read(await w.h.app.request('/v1/books-check/latest', { headers: p.on(w.profileId) }));
      const month = async (p: Person) => (await read(await w.h.app.request('/v1/books-check/counts?month=2026-11', { headers: p.on(w.profileId) }))).counts.R15 as number;
      const full = await latest(w.head);
      const finding = full.findings.find((f: Loose) => f.rule === 'R15');
      expect(finding.actionArgs).toMatchObject({ employeeId: w.employeeId, firstName: 'Lina' });
      expect(await month(w.head)).toBe(1);

      const hidden = await latest(w.staff);
      expect(hidden.access).toBe('full');
      expect(JSON.stringify(hidden)).not.toMatch(/Lina|Khoury|R16:|OPEN_FORM_101/);
      expect(hidden.run.counts.byRule.R15).toBe(0);
      expect(hidden.run.counts.suggested).toBe(full.run.counts.suggested - 1);
      expect(await month(w.staff)).toBe(0);

      await w.payroll(w.staff.userId, true);
      expect((await latest(w.staff)).findings.map((f: Loose) => f.id)).toContain(finding.id);
      expect(await month(w.staff)).toBe(1);
    });
  });
}
