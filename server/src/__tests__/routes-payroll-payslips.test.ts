import { describe, expect, it } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { defaultDeskMonth } from '../payroll/month.js';
import { businessOf, person, read, shared } from './helpers/accountants.js';
import { addEmployee, call, clientBase, IL_ID_1, IL_ID_2, ownerBase, payrollHarness, payrollSetup, type PayrollHarness } from './helpers/payroll.js';

/**
 * MUT-994 (epic MUT-989, ADR-395, ADR-396): payslips. The accountant files, replaces and withdraws one PDF per employee
 * and month; the owner and the accountant read and download the live ones (60-second links); the desk reads every
 * client's month in a fixed number of queries. The harness clock is 2026-11-06 (Asia/Jerusalem).
 */

const payslipsOf = (profileId: string, employeeId: string, door: 'owner' | 'client' = 'client') => `${door === 'owner' ? ownerBase(profileId) : clientBase(profileId)}/employees/${employeeId}/payslips`;

/** Starts, "uploads" and completes a payslip through the client door. */
async function file(h: PayrollHarness, headers: Record<string, string>, profileId: string, employeeId: string, month: string, over: { filename?: string; batch?: 'SINGLE' | 'BULK' } = {}) {
  const started = await call(h, 'POST', payslipsOf(profileId, employeeId), headers, { month, filename: over.filename ?? 'payslip-2026-11-lina.pdf', mimeType: 'application/pdf', sizeBytes: 3000 });
  if (started.status !== 201) return { started, fileId: null as unknown as string, res: started };
  const { fileId } = await read(started);
  const row = (await h.store.payroll.getFile(profileId, fileId))!;
  h.storage.put(row.storageKey, { sizeBytes: 3000, contentType: 'application/pdf' });
  const res = await call(h, 'POST', `${payslipsOf(profileId, employeeId)}/${fileId}/complete`, headers, { month, ...(over.batch ? { batch: over.batch } : {}) });
  return { started, fileId: fileId as string, res };
}

const trail = async (h: PayrollHarness, profileId: string) => (await h.store.audit.listByOrganization(profileId, 200)).filter((e) => e.action.startsWith('payroll.payslip.')).reverse();

describe('filing', () => {
  it('start → PUT → complete: live for its month, audited with ids and the month only, metered once', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
    const early = await call(h, 'POST', payslipsOf(profileId, employee.id), accountant.auth, { month: '2026-11', filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 100 });
    const { fileId } = await read(early);
    const row = (await h.store.payroll.getFile(profileId, fileId))!;
    expect(row.storageKey).toBe(`org/${profileId}/payroll/${fileId}`);
    const incomplete = await call(h, 'POST', `${payslipsOf(profileId, employee.id)}/${fileId}/complete`, accountant.auth, { month: '2026-11' });
    expect(incomplete.status).toBe(422);
    expect((await read(incomplete)).error.details).toMatchObject({ reason: 'UPLOAD_INCOMPLETE' });
    h.storage.put(row.storageKey, { sizeBytes: 100, contentType: 'application/pdf' });
    const done = await call(h, 'POST', `${payslipsOf(profileId, employee.id)}/${fileId}/complete`, accountant.auth, { month: '2026-11' });
    expect(done.status).toBe(200);
    expect(await read(done)).toMatchObject({ id: fileId, employeeId: employee.id, month: '2026-11', scanStatus: 'PENDING', uploadedByUserId: accountant.userId });
    // A repeat changes nothing: one row in the trail, one meter event.
    expect((await call(h, 'POST', `${payslipsOf(profileId, employee.id)}/${fileId}/complete`, accountant.auth, { month: '2026-11' })).status).toBe(200);
    const rows = await trail(h, profileId);
    expect(rows).toEqual([expect.objectContaining({ action: 'payroll.payslip.uploaded', actorType: 'USER', actorId: accountant.userId, entityType: 'payslip', entityId: fileId, metadata: { employeeId: employee.id, month: '2026-11', as: 'accountant' } })]);
    expect(JSON.stringify(rows)).not.toMatch(/lina|khoury|payslip-2026/i);
    const events = (h.store.usage as unknown as { allEvents(): Array<Record<string, unknown>> }).allEvents().filter((e) => e.kind === 'PAYSLIP_UPLOADED');
    expect(events).toEqual([expect.objectContaining({ detail: 'SINGLE', entityKey: fileId, organizationId: profileId, actorUserId: accountant.userId })]);
  });

  it('a bulk file is metered as BULK', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    await file(h, accountant.auth, profileId, employee.id, '2026-11', { batch: 'BULK' });
    const events = (h.store.usage as unknown as { allEvents(): Array<Record<string, unknown>> }).allEvents().filter((e) => e.kind === 'PAYSLIP_UPLOADED');
    expect(events.map((e) => e.detail)).toEqual(['BULK']);
  });

  it('replacing keeps one live payslip: the earlier row is superseded, its file kept, the trail says replaced', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const first = await file(h, accountant.auth, profileId, employee.id, '2026-11');
    const second = await file(h, accountant.auth, profileId, employee.id, '2026-11');
    expect(second.res.status).toBe(200);
    // The owner's list has the second only.
    const list = await read(await call(h, 'GET', payslipsOf(profileId, employee.id, 'owner'), owner.auth));
    expect(list.items.map((p: { id: string }) => p.id)).toEqual([second.fileId]);
    // AC3: the earlier file is not downloadable, yet its row and file remain, and the trail names it.
    await markAllClean(h.store);
    expect((await call(h, 'GET', `${payslipsOf(profileId, employee.id, 'owner')}/${first.fileId}/download`, owner.auth)).status).toBe(404);
    expect((await h.store.payroll.getPayslip(profileId, first.fileId))?.supersededAt).not.toBeNull();
    expect(await h.store.payroll.getFile(profileId, first.fileId)).not.toBeNull();
    const rows = await trail(h, profileId);
    expect(rows.map((r) => [r.action, r.entityId])).toEqual([
      ['payroll.payslip.uploaded', first.fileId],
      ['payroll.payslip.replaced', second.fileId],
    ]);
    expect(rows[1]!.metadata).toMatchObject({ replacedPayslipId: first.fileId, month: '2026-11' });
  });

  it('withdrawing takes it off the list and the desk, audited; the file stays; a repeat is 404', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const filed = await file(h, accountant.auth, profileId, employee.id, '2026-11');
    expect((await call(h, 'DELETE', `${payslipsOf(profileId, employee.id)}/${filed.fileId}`, accountant.auth)).status).toBe(204);
    expect((await read(await call(h, 'GET', payslipsOf(profileId, employee.id), accountant.auth))).items).toEqual([]);
    expect((await call(h, 'DELETE', `${payslipsOf(profileId, employee.id)}/${filed.fileId}`, accountant.auth)).status).toBe(404);
    expect(await h.store.payroll.getFile(profileId, filed.fileId)).not.toBeNull();
    expect((await trail(h, profileId)).map((r) => r.action)).toEqual(['payroll.payslip.uploaded', 'payroll.payslip.withdrawn']);
    // A new payslip can be filed for the month again.
    expect((await file(h, accountant.auth, profileId, employee.id, '2026-11')).res.status).toBe(200);
  });

  it('only a month the employee was active in, and not one that has not started', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2026-09-20', endOn: '2026-10-10' });
    const reason = async (month: string) => {
      const res = await call(h, 'POST', payslipsOf(profileId, employee.id), accountant.auth, { month, filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10 });
      return [res.status, res.status === 422 ? (await read(res)).error.details.reason : null];
    };
    expect(await reason('2026-08')).toEqual([422, 'EMPLOYEE_NOT_ACTIVE_IN_MONTH']);
    expect(await reason('2026-09')).toEqual([201, null]);
    expect(await reason('2026-10')).toEqual([201, null]);
    expect(await reason('2026-11')).toEqual([422, 'EMPLOYEE_NOT_ACTIVE_IN_MONTH']);
    expect(await reason('2026-12')).toEqual([422, 'MONTH_IN_FUTURE']);
    expect((await call(h, 'POST', payslipsOf(profileId, employee.id), accountant.auth, { month: '2026-13', filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10 })).status).toBe(422);
  });

  it('a PDF up to 5 MB, nothing else', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const start = (body: Record<string, unknown>) => call(h, 'POST', payslipsOf(profileId, employee.id), accountant.auth, { month: '2026-11', filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10, ...body });
    expect((await start({ mimeType: 'image/jpeg' })).status).toBe(422);
    expect((await start({ sizeBytes: 5 * 1024 * 1024 + 1 })).status).toBe(422);
    expect((await start({ sizeBytes: 5 * 1024 * 1024 })).status).toBe(201);
    expect((await start({ filename: '../x.pdf' })).status).toBe(422);
  });

  it('a file started for one employee does not complete onto another, nor into another month than a live one', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const a = await addEmployee(h, owner.auth, ownerBase(profileId));
    const b = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Omar', lastName: 'Saleh', idNumber: IL_ID_2 });
    const started = await read(await call(h, 'POST', payslipsOf(profileId, a.id), accountant.auth, { month: '2026-11', filename: 'p.pdf', mimeType: 'application/pdf', sizeBytes: 10 }));
    h.storage.put((await h.store.payroll.getFile(profileId, started.fileId))!.storageKey, { sizeBytes: 10, contentType: 'application/pdf' });
    expect((await call(h, 'POST', `${payslipsOf(profileId, b.id)}/${started.fileId}/complete`, accountant.auth, { month: '2026-11' })).status).toBe(404);
    // An employee document is not a payslip.
    const other = await call(h, 'POST', `${clientBase(profileId)}/employees/${a.id}/items/il.form101/uploads`, accountant.auth, { filename: 'f.pdf', mimeType: 'application/pdf', sizeBytes: 10 });
    expect((await call(h, 'POST', `${payslipsOf(profileId, a.id)}/${(await read(other)).fileId}/complete`, accountant.auth, { month: '2026-11' })).status).toBe(404);
  });
});

describe('the owner and the accountant file alike (MUT-1575, ADR-561)', () => {
  it('the owner and co-owner list, download, file, replace and withdraw; the trail says who', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const filed = await file(h, accountant.auth, profileId, employee.id, '2026-11');
    await markAllClean(h.store);

    const list = await read(await call(h, 'GET', payslipsOf(profileId, employee.id, 'owner'), owner.auth));
    expect(list.items).toEqual([expect.objectContaining({ id: filed.fileId, month: '2026-11', filename: 'payslip-2026-11-lina.pdf', sizeBytes: 3000, salary: null })]);
    const dl = await call(h, 'GET', `${payslipsOf(profileId, employee.id, 'owner')}/${filed.fileId}/download`, owner.auth);
    expect(dl.status).toBe(200);
    const link = await read(dl);
    expect(new Date(link.expiresAt).getTime() - h.now().getTime()).toBe(60_000);
    expect(link.url).toContain(`org/${profileId}/payroll/${filed.fileId}`);
    expect(link.url).toContain('generation=');

    // The owner files a payslip for another month through the owner's door, replaces it, and withdraws it.
    const ownerFiles = async (month: string) => {
      const started = await call(h, 'POST', payslipsOf(profileId, employee.id, 'owner'), owner.auth, { month, filename: 'mine.pdf', mimeType: 'application/pdf', sizeBytes: 3000 });
      expect(started.status).toBe(201);
      const { fileId } = await read(started);
      h.storage.put((await h.store.payroll.getFile(profileId, fileId))!.storageKey, { sizeBytes: 3000, contentType: 'application/pdf' });
      return { fileId: fileId as string, res: await call(h, 'POST', `${payslipsOf(profileId, employee.id, 'owner')}/${fileId}/complete`, owner.auth, { month }) };
    };
    const mine = await ownerFiles('2026-11');
    expect(mine.res.status).toBe(200);
    expect(await read(mine.res)).toMatchObject({ month: '2026-11', uploadedByUserId: owner.userId, salary: null });
    expect((await call(h, 'DELETE', `${payslipsOf(profileId, employee.id, 'owner')}/${mine.fileId}`, owner.auth)).status).toBe(204);

    const downloads = (await trail(h, profileId)).filter((e) => e.action === 'payroll.payslip.downloaded');
    expect(downloads).toEqual([expect.objectContaining({ actorId: owner.userId, entityId: filed.fileId, metadata: { employeeId: employee.id, month: '2026-11', as: 'owner' } })]);
    const actions = (await trail(h, profileId)).map((e) => [e.action, (e.metadata as { as?: string }).as]);
    expect(actions).toEqual([
      ['payroll.payslip.uploaded', 'accountant'],
      ['payroll.payslip.downloaded', 'owner'],
      ['payroll.payslip.replaced', 'owner'],
      ['payroll.payslip.withdrawn', 'owner'],
    ]);
  });

  it('not before the scan is clean; a stranger, a revoked accountant and a foreign payslip are 404', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const filed = await file(h, accountant.auth, profileId, employee.id, '2026-11');
    const path = `${payslipsOf(profileId, employee.id)}/${filed.fileId}/download`;
    const pending = await call(h, 'GET', path, accountant.auth);
    expect(pending.status).toBe(422);
    expect((await read(pending)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY', scanStatus: 'PENDING' });
    const stranger = await person(h, { displayName: 'Stranger' });
    expect((await call(h, 'GET', payslipsOf(profileId, employee.id, 'owner'), stranger.auth)).status).toBe(404);
    expect((await call(h, 'GET', payslipsOf(profileId, employee.id), stranger.auth)).status).toBe(404);
    // Another profile's payslip id under this profile's employee.
    const otherOwner = await person(h, { displayName: 'Other Owner' });
    const otherProfile = await businessOf(h, otherOwner, 'Other Studio');
    const otherAccountant = await shared(h, otherOwner, otherProfile);
    const otherEmployee = await addEmployee(h, otherOwner.auth, ownerBase(otherProfile));
    const otherFiled = await file(h, otherAccountant.auth, otherProfile, otherEmployee.id, '2026-11');
    await markAllClean(h.store);
    expect((await call(h, 'GET', `${payslipsOf(profileId, employee.id)}/${otherFiled.fileId}/download`, accountant.auth)).status).toBe(404);
  });

  it('PAYROLL off: every payslip route and the desk answer 404 before authentication', async () => {
    const h = payrollHarness({ payroll: null });
    const { profileId } = await payrollSetup(h);
    const id = '00000000-0000-4000-8000-000000000000';
    for (const [method, path] of [
      ['GET', `${ownerBase(profileId)}/employees/${id}/payslips`],
      ['POST', `${clientBase(profileId)}/employees/${id}/payslips`],
      ['POST', `${clientBase(profileId)}/employees/${id}/payslips/${id}/complete`],
      ['DELETE', `${clientBase(profileId)}/employees/${id}/payslips/${id}`],
      ['GET', `${clientBase(profileId)}/employees/${id}/payslips/${id}/download`],
      ['POST', `${clientBase(profileId)}/match-ids`],
      ['GET', '/v1/clients/payroll/month-status'],
    ] as const) expect([method, path, (await call(h, method, path, {}, method === 'GET' || method === 'DELETE' ? undefined : {})).status]).toEqual([method, path, 404]);
  });
});

describe('the desk: GET /v1/clients/payroll/month-status (AC2)', () => {
  it('counts the employees active in the month and their live payslips, per client', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const second = await businessOf(h, owner, 'Second Studio');
    await shared(h, owner, second, accountant);
    const empty = await businessOf(h, owner, 'No Staff');
    await shared(h, owner, empty, accountant);
    const door = clientBase(profileId);
    // Active in November: started before its end, no end day.
    const stayer = await addEmployee(h, accountant.auth, door, { firstName: 'A', lastName: 'A', startOn: '2026-10-01' });
    // Starts mid-November: active in November, not in October.
    const joiner = await addEmployee(h, accountant.auth, door, { firstName: 'B', lastName: 'B', startOn: '2026-11-20', idNumber: IL_ID_1 });
    // Left on 31 October: active in October, not in November.
    const leaver = await addEmployee(h, accountant.auth, door, { firstName: 'C', lastName: 'C', startOn: '2026-01-01', endOn: '2026-10-31', idNumber: IL_ID_2 });
    // Left on 1 November: active in November too.
    await addEmployee(h, accountant.auth, door, { firstName: 'D', lastName: 'D', startOn: '2026-01-01', endOn: '2026-11-01' });
    await addEmployee(h, accountant.auth, clientBase(second), { firstName: 'E', lastName: 'E', startOn: '2026-11-30' });

    await file(h, accountant.auth, profileId, stayer.id, '2026-11');
    await file(h, accountant.auth, profileId, joiner.id, '2026-11');
    const withdrawn = await file(h, accountant.auth, profileId, stayer.id, '2026-10');
    await file(h, accountant.auth, profileId, leaver.id, '2026-10');
    // A withdrawn payslip counts for nothing.
    await call(h, 'DELETE', `${payslipsOf(profileId, joiner.id)}/${(await h.store.payroll.listLivePayslips(profileId, joiner.id))[0]!.payslip.id}`, accountant.auth);
    void withdrawn;

    const nov = await read(await call(h, 'GET', '/v1/clients/payroll/month-status?month=2026-11', accountant.auth));
    const by = (res: typeof nov) => Object.fromEntries(res.items.map((i: { profileId: string; active: number; withPayslip: number }) => [i.profileId, [i.active, i.withPayslip]]));
    expect(nov.month).toBe('2026-11');
    expect(by(nov)).toEqual({ [profileId]: [3, 1], [second]: [1, 0], [empty]: [0, 0] });
    const oct = await read(await call(h, 'GET', '/v1/clients/payroll/month-status?month=2026-10', accountant.auth));
    expect(by(oct)[profileId]).toEqual([3, 2]);
    expect(oct.items.every((i: Record<string, unknown>) => Object.keys(i).sort().join() === 'active,paid,profileId,withPayslip')).toBe(true);
    // Default month on 6 November is October (before the 15th).
    expect((await read(await call(h, 'GET', '/v1/clients/payroll/month-status', accountant.auth))).month).toBe('2026-10');
  });

  it('lists only the accountant’s own clients, and a person with none gets an empty list', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    await addEmployee(h, owner.auth, ownerBase(profileId));
    const stranger = await person(h, { displayName: 'Stranger' });
    expect((await read(await call(h, 'GET', '/v1/clients/payroll/month-status?month=2026-11', stranger.auth))).items).toEqual([]);
    expect((await read(await call(h, 'GET', '/v1/clients/payroll/month-status?month=2026-11', accountant.auth))).items.map((i: { profileId: string }) => i.profileId)).toEqual([profileId]);
    expect((await call(h, 'GET', '/v1/clients/payroll/month-status?month=2026-13', accountant.auth)).status).toBe(422);
  });

  it('the owner has no desk', async () => {
    const h = payrollHarness();
    const { owner } = await payrollSetup(h);
    expect((await read(await call(h, 'GET', '/v1/clients/payroll/month-status?month=2026-11', owner.auth))).items).toEqual([]);
  });

  it('the default month: the previous one until the 15th, then the current (Asia/Jerusalem)', () => {
    expect(defaultDeskMonth(new Date('2026-12-14T21:30:00Z'))).toBe('2026-11');
    expect(defaultDeskMonth(new Date('2026-12-01T00:00:00Z'))).toBe('2026-11');
    expect(defaultDeskMonth(new Date('2026-12-14T10:00:00Z'))).toBe('2026-11');
    expect(defaultDeskMonth(new Date('2026-12-15T10:00:00Z'))).toBe('2026-12');
    expect(defaultDeskMonth(new Date('2027-01-05T10:00:00Z'))).toBe('2026-12');
    expect(defaultDeskMonth(new Date('2026-12-31T22:30:00Z'))).toBe('2026-12'); // 1 Jan in Israel is Jan 1: previous month is Dec
  });
});

describe('match-ids (MUT-997, AC4)', () => {
  it('returns this client’s employees only, takes up to 500, and is not logged', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const mine = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: IL_ID_1 });
    // Another client of the same accountant holds the other ID.
    const otherProfile = await businessOf(h, owner, 'Second Studio');
    await shared(h, owner, otherProfile, accountant);
    await addEmployee(h, owner.auth, ownerBase(otherProfile), { idNumber: IL_ID_2 });
    const match = (candidates: string[], headers = accountant.auth) => call(h, 'POST', `${clientBase(profileId)}/match-ids`, headers, { candidates });
    const res = await match(['123456782', '000000018', 'not an id', '12345678', '123-456-782']);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ matches: [{ candidate: '123456782', employeeId: mine.id }, { candidate: '123-456-782', employeeId: mine.id }] });
    expect((await match(Array.from({ length: 500 }, (_, i) => String(i).padStart(9, '0')))).status).toBe(200);
    expect((await match(Array.from({ length: 501 }, (_, i) => String(i)))).status).toBe(422);
    expect((await match(['1'.repeat(21)])).status).toBe(422);
    expect((await match([])).status).toBe(422);
    // The owner's door has no match-ids; a stranger is 404.
    expect((await call(h, 'POST', `${ownerBase(profileId)}/match-ids`, owner.auth, { candidates: ['123456782'] })).status).toBe(404);
    expect((await match(['123456782'], (await person(h, { displayName: 'Stranger' })).auth)).status).toBe(404);
  });
});
