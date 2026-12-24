import { describe, expect, it } from 'vitest';
import { read } from './helpers/accountants.js';
import { addEmployee, call, clientBase, IL_ID_1, IL_ID_2, ownerBase, payrollHarness, payrollSetup } from './helpers/payroll.js';

/**
 * MUT-992 (epic MUT-989, ADR-395, ADR-396): employees through both doors: add, read, edit, end, reopen, delete; the ID
 * number sealed and unique per profile; the checklist copied from the Israeli template; the flag; /v1/me.
 */

const START_KEYS = ['il.id_card', 'il.form101', 'il.bank_letter', 'il.contract', 'il.pension_form', 'il.study_fund', 'il.work_permit', 'il.tax_credit'];
const LEAVING_KEYS = ['il.notice', 'il.form161', 'il.final_payslip', 'il.pension_release', 'il.severance'];

describe('adding an employee', () => {
  it('copies the Start-of-job items, keeps the ID number sealed and answers without it', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const created = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1, position: 'Cashier' });
    expect(created).toMatchObject({ firstName: 'Lina', lastName: 'Khoury', idNumberLast4: '6782', idNumber: null, position: 'Cashier', startOn: '2026-11-01', endOn: null, status: 'ACTIVE', jurisdiction: 'IL', createdByUserId: owner.userId });
    expect(created.items.map((i: { key: string }) => i.key)).toEqual(START_KEYS);
    expect(created.items[1]).toMatchObject({ key: 'il.form101', group: 'START', required: true, status: 'PENDING', file: null, names: { ar: 'نموذج 101', en: 'Form 101', he: 'טופס 101' } });
    const row = (await h.store.payroll.getEmployee(profileId, created.id))!;
    expect(row.idNumberSealed).not.toContain(IL_ID_1);
    expect(row.idNumberDigest).toMatch(/^[0-9a-f]{64}$/);
    const audit = (await h.store.audit.listByOrganization(profileId, 50)).filter((e) => e.action === 'payroll.employee.created');
    expect(audit).toEqual([expect.objectContaining({ actorType: 'USER', actorId: owner.userId, entityType: 'employee', entityId: created.id, metadata: { templateVersion: 1, as: 'owner' } })]);
  });

  it('an employee created with an end day gets the Leaving items too', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const created = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2025-01-01', endOn: '2026-10-31' });
    expect(created.items.map((i: { key: string }) => i.key)).toEqual([...START_KEYS, ...LEAVING_KEYS]);
    expect(created.status).toBe('LEFT');
  });

  it('the ID number is optional, unique on the profile when given, and may repeat across profiles', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    await addEmployee(h, owner.auth, ownerBase(profileId));
    await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Second' });
    await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
    const again = await call(h, 'POST', `${ownerBase(profileId)}/employees`, owner.auth, { firstName: 'Dup', lastName: 'X', startOn: '2026-11-01', idNumber: ` ${IL_ID_1.slice(0, 4)}-${IL_ID_1.slice(4)} ` });
    expect(again.status).toBe(409);
    // MUT-1822: the answer names who has it.
    expect((await read(again)).error.details).toEqual({ reason: 'ID_NUMBER_TAKEN', employeeId: expect.any(String), status: 'ACTIVE' });
    const { businessOf } = await import('./helpers/accountants.js');
    const other = await businessOf(h, owner, 'Second Shop');
    expect((await call(h, 'POST', `${ownerBase(other)}/employees`, owner.auth, { firstName: 'Same', lastName: 'Person', startOn: '2026-11-01', idNumber: IL_ID_1 })).status).toBe(201);
  });

  it('refuses a bad ID number, a bad day, and an end before the start', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const body = { firstName: 'A', lastName: 'B', startOn: '2026-11-01' };
    const bad = await call(h, 'POST', `${ownerBase(profileId)}/employees`, owner.auth, { ...body, idNumber: '123456789' });
    expect(bad.status).toBe(422);
    expect((await read(bad)).error.details).toMatchObject({ reason: 'ID_NUMBER_INVALID' });
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees`, owner.auth, { ...body, startOn: '2026-02-31' })).status).toBe(422);
    const backwards = await call(h, 'POST', `${ownerBase(profileId)}/employees`, owner.auth, { ...body, endOn: '2026-10-01' });
    expect((await read(backwards)).error.details).toMatchObject({ reason: 'END_BEFORE_START' });
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees`, owner.auth, { ...body, salary: 5000 })).status).toBe(201);
    // No salary, bank or tax field exists: an extra key is ignored, never stored.
    const [stored] = (await h.store.payroll.listEmployees(profileId)).filter((e) => e.firstName === 'A');
    expect(Object.keys(stored!)).not.toContain('salary');
  });

  it('the accountant adds through his door; the row and the audit name him', async () => {
    const h = payrollHarness();
    const { profileId, accountant } = await payrollSetup(h);
    const created = await addEmployee(h, accountant.auth, clientBase(profileId));
    expect(created.createdByUserId).toBe(accountant.userId);
    const [row] = (await h.store.audit.listByOrganization(profileId, 50)).filter((e) => e.action === 'payroll.employee.created');
    expect(row).toMatchObject({ actorId: accountant.userId, metadata: { as: 'accountant', templateVersion: 1 } });
  });
});

describe('reading', () => {
  it('lists with the last 4 only and checklist counts; one employee returns the full number', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const created = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
    await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Adam', lastName: 'Abbas', idNumber: 'p1234567' });
    const list = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees`, owner.auth));
    expect(list.items.map((e: { lastName: string }) => e.lastName)).toEqual(['Abbas', 'Khoury']);
    expect(list.items[1]).toMatchObject({ idNumberLast4: '6782', checklist: { required: 4, done: 0 } });
    expect(JSON.stringify(list)).not.toContain(IL_ID_1);
    expect(list.items[1]).not.toHaveProperty('idNumber');
    const one = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth));
    expect(one.idNumber).toEqual({ type: 'IL_ID', value: IL_ID_1 });
    const passport = list.items[0];
    expect((await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${passport.id}`, owner.auth))).idNumber).toEqual({ type: 'PASSPORT', value: 'P1234567' });
  });

  it('audits the full-number read once per person, employee and UTC day; never when there is no number', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const withId = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
    const without = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'No', lastName: 'Id' });
    const views = async () => (await h.store.audit.listByOrganization(profileId, 100)).filter((e) => e.action === 'payroll.employee.id_viewed');
    for (let i = 0; i < 3; i++) await call(h, 'GET', `${ownerBase(profileId)}/employees/${withId.id}`, owner.auth);
    await call(h, 'GET', `${ownerBase(profileId)}/employees/${without.id}`, owner.auth);
    expect(await views()).toHaveLength(1);
    await call(h, 'GET', `${clientBase(profileId)}/employees/${withId.id}`, accountant.auth);
    expect((await views()).map((e) => e.actorId).sort()).toEqual([owner.userId, accountant.userId].sort());
    h.setNow(new Date(h.now().getTime() + 86_400_000));
    await call(h, 'GET', `${ownerBase(profileId)}/employees/${withId.id}`, owner.auth);
    const all = await views();
    expect(all).toHaveLength(3);
    for (const row of all) expect(row).toMatchObject({ entityType: 'employee', entityId: withId.id, metadata: { as: expect.any(String) } });
    expect(JSON.stringify(all)).not.toContain(IL_ID_1);
  });

  it('another profile\'s employee is 404, even to an owner of something else', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const created = await addEmployee(h, owner.auth, ownerBase(profileId));
    const { businessOf } = await import('./helpers/accountants.js');
    const other = await businessOf(h, owner, 'Other');
    expect((await call(h, 'GET', `${ownerBase(other)}/employees/${created.id}`, owner.auth)).status).toBe(404);
  });
});

describe('editing, ending, reopening, deleting', () => {
  it('edits names and position; changing the number re-seals it; null clears it', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const created = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
    const edited = await read(await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth, { lastName: 'Haddad', position: 'Manager', idNumber: IL_ID_2 }));
    expect(edited).toMatchObject({ lastName: 'Haddad', position: 'Manager', idNumberLast4: '0018', idNumber: null });
    const [updated] = (await h.store.audit.listByOrganization(profileId, 50)).filter((e) => e.action === 'payroll.employee.updated');
    expect(updated!.metadata).toEqual({ fields: 'idNumber,lastName,position', as: 'owner' });
    const cleared = await read(await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth, { idNumber: null }));
    expect(cleared.idNumberLast4).toBeNull();
    expect((await h.store.payroll.getEmployee(profileId, created.id))!.idNumberDigest).toBeNull();
  });

  it('ending adds the Leaving items once; reopening keeps them as history; LEFT is derived from the end day', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const created = await addEmployee(h, owner.auth, ownerBase(profileId));
    // T0 is 2026-11-06: an end day still ahead is ACTIVE.
    const ending = await read(await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth, { endOn: '2026-11-30' }));
    expect(ending.status).toBe('ACTIVE');
    expect(ending.items.filter((i: { group: string }) => i.group === 'LEAVING').map((i: { key: string }) => i.key)).toEqual(LEAVING_KEYS);
    const ended = await read(await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth, { endOn: '2026-11-02' }));
    expect(ended.status).toBe('LEFT');
    expect(ended.items).toHaveLength(START_KEYS.length + LEAVING_KEYS.length);
    const reopened = await read(await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth, { endOn: null }));
    expect(reopened).toMatchObject({ status: 'ACTIVE', endOn: null });
    expect(reopened.items).toHaveLength(START_KEYS.length + LEAVING_KEYS.length);
    const actions = (await h.store.audit.listByOrganization(profileId, 50)).map((e) => e.action).filter((a) => a.startsWith('payroll.employee.'));
    expect(actions).toEqual(expect.arrayContaining(['payroll.employee.ended', 'payroll.employee.reopened']));
    expect((await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth, { endOn: '2026-10-01' })).status).toBe(422);
  });

  it('delete is soft: gone from the list and 404, the number cleared and free again', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const created = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
    expect((await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth)).status).toBe(204);
    expect((await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth)).status).toBe(404);
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${created.id}`, owner.auth)).status).toBe(404);
    expect((await read(await call(h, 'GET', `${ownerBase(profileId)}/employees`, owner.auth))).items).toEqual([]);
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees`, owner.auth, { firstName: 'Re', lastName: 'Hired', startOn: '2026-11-01', idNumber: IL_ID_1 })).status).toBe(201);
    expect((await h.store.audit.listByOrganization(profileId, 50)).some((e) => e.action === 'payroll.employee.deleted' && e.entityId === created.id)).toBe(true);
  });
});

describe('the PAYROLL flag and /v1/me', () => {
  it('off: every payroll route answers 404 before authentication, and /v1/me names no payroll', async () => {
    const h = payrollHarness({ payroll: null });
    const { owner, profileId, accountant } = await payrollSetup(h);
    const id = '00000000-0000-4000-8000-000000000000';
    for (const base of [ownerBase(profileId), clientBase(profileId)]) {
      for (const [method, path] of [
        ['GET', '/employees'],
        ['POST', '/employees'],
        ['GET', `/employees/${id}`],
        ['PATCH', `/employees/${id}`],
        ['DELETE', `/employees/${id}`],
        ['PATCH', `/employees/${id}/items/il.form101`],
        ['POST', `/employees/${id}/items/il.form101/uploads`],
        ['POST', `/employees/${id}/items/il.form101/uploads/${id}/complete`],
        ['GET', `/employees/${id}/items/il.form101/download`],
      ] as const) {
        // No credentials at all: still 404, not 401.
        expect(`${method} ${path} ${(await call(h, method, `${base}${path}`, {}, method === 'GET' || method === 'DELETE' ? undefined : {})).status}`).toBe(`${method} ${path} 404`);
      }
    }
    const me = async (auth: Record<string, string>) => read(await h.app.request('/v1/me', { headers: auth }));
    expect((await me(owner.auth)).user.features).not.toContain('payroll');
    expect((await me(accountant.auth)).user.features).not.toContain('payroll');
  });

  it('on: /v1/me names payroll for the owner of a business and an active accountant, not for someone with only a personal profile', async () => {
    const h = payrollHarness();
    const { owner, accountant } = await payrollSetup(h);
    const me = async (auth: Record<string, string>) => read(await h.app.request('/v1/me', { headers: auth }));
    expect((await me(owner.auth)).user.features).toContain('payroll');
    expect((await me(accountant.auth)).user.features).toContain('payroll');
    const { person } = await import('./helpers/accountants.js');
    expect((await me((await person(h)).auth)).user.features).not.toContain('payroll');
  });

  it('MUT-1901: /v1/me names form_101 beside payroll only while FORM_101 is on', async () => {
    const off = payrollHarness();
    const offSetup = await payrollSetup(off);
    expect((await read(await off.app.request('/v1/me', { headers: offSetup.owner.auth }))).user.features).not.toContain('form_101');
    const { TEST_VAULT } = await import('./helpers/payroll.js');
    const h = payrollHarness({ payroll: { vault: TEST_VAULT, form101: true } });
    const { owner, accountant } = await payrollSetup(h);
    const me = async (auth: Record<string, string>) => read(await h.app.request('/v1/me', { headers: auth }));
    expect((await me(owner.auth)).user.features).toEqual(expect.arrayContaining(['payroll', 'form_101']));
    expect((await me(accountant.auth)).user.features).toContain('form_101');
    const { person } = await import('./helpers/accountants.js');
    expect((await me((await person(h)).auth)).user.features).not.toContain('form_101');
  });
});
