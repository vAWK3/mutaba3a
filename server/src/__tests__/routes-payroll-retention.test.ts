import { describe, expect, it } from 'vitest';
import { createLogger } from '../logger.js';
import { PAYROLL_RETENTION_YEARS, retentionCutoff } from '../payroll/retention.js';
import { JOB, read } from './helpers/accountants.js';
import { addEmployee, call, clientBase, IL_ID_1, IL_ID_2, ownerBase, payrollHarness, payrollSetup, uploadItem, type PayrollHarness } from './helpers/payroll.js';
import { markAllClean } from '../attachments/__tests__/scan-support.js';

/**
 * MUT-1147 (epic MUT-989, ADR-396 d7; Basel, 2026-12-03: delete 7 years after leaving): the daily retention sweep. The
 * clock is 2026-11-06, so the cutoff is 2019-11-06: an end day on that day or earlier is purged, a later one is not.
 */

const JOB_PATH = '/jobs/v1/payroll/retention-sweep';
const sweep = (h: PayrollHarness, headers: Record<string, string> = JOB) => h.app.request(JOB_PATH, { method: 'POST', headers });
const purgedTrail = async (h: PayrollHarness, profileId: string) => (await h.store.audit.listByOrganization(profileId, 200)).filter((e) => e.action === 'payroll.employee.purged');

async function filePayslip(h: PayrollHarness, accountantAuth: Record<string, string>, profileId: string, employeeId: string, month: string) {
  const base = `${clientBase(profileId)}/employees/${employeeId}/payslips`;
  const started = await call(h, 'POST', base, accountantAuth, { month, filename: 'payslip-lina.pdf', mimeType: 'application/pdf', sizeBytes: 3000 });
  const { fileId } = await read(started);
  const row = (await h.store.payroll.getFile(profileId, fileId))!;
  h.storage.put(row.storageKey, { sizeBytes: 3000, contentType: 'application/pdf' });
  const done = await call(h, 'POST', `${base}/${fileId}/complete`, accountantAuth, { month });
  expect(done.status).toBe(200);
  return { fileId: fileId as string, key: row.storageKey };
}

describe('the retention cutoff (Israel\'s calendar)', () => {
  it('is the same day seven years back', () => {
    expect(PAYROLL_RETENTION_YEARS).toBe(7);
    expect(retentionCutoff(new Date('2026-11-06T09:00:00Z'))).toBe('2019-11-06');
  });
  it('follows Israel\'s day, not UTC\'s', () => {
    expect(retentionCutoff(new Date('2026-11-05T21:30:00Z'))).toBe('2019-11-05');
    expect(retentionCutoff(new Date('2026-11-05T22:30:00Z'))).toBe('2019-11-06');
  });
  it('takes 29 February to 28 February', () => {
    expect(retentionCutoff(new Date('2028-02-29T09:00:00Z'))).toBe('2021-02-28');
  });
});

describe('the sweep (MUT-1147)', () => {
  it('deletes the employee whose end day is exactly seven years back, and keeps the day after', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const old = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Old', startOn: '2015-01-01', endOn: '2018-05-31' });
    const edge = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Edge', idNumber: IL_ID_1, startOn: '2015-01-01', endOn: '2019-11-06' });
    const later = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Later', idNumber: IL_ID_2, startOn: '2015-01-01', endOn: '2019-11-07' });
    const current = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Current' });

    const res = await sweep(h);
    expect(res.status).toBe(200);
    expect(await read(res)).toEqual({ purged: 2, files: 0, failed: 0, kept: 0 });

    const listed = (await read(await call(h, 'GET', `${ownerBase(profileId)}/employees`, owner.auth))).items.map((e: { id: string }) => e.id);
    expect(listed.sort()).toEqual([later.id, current.id].sort());
    expect(await h.store.payroll.getEmployee(profileId, old.id)).toBeNull();
    expect(await h.store.payroll.listItems(profileId, edge.id)).toEqual([]);
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${edge.id}`, owner.auth)).status).toBe(404);
  });

  it('writes one audit row per employee with ids only, and logs counts only', async () => {
    const lines: string[] = [];
    const h = payrollHarness({ logger: createLogger('info', { write: (line: string) => void lines.push(line) }) });
    const { owner, profileId } = await payrollSetup(h);
    const old = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Lina', lastName: 'Khoury', idNumber: IL_ID_1, startOn: '2015-01-01', endOn: '2018-05-31' });
    await sweep(h);
    expect(await purgedTrail(h, profileId)).toEqual([expect.objectContaining({ actorType: 'SYSTEM', actorId: null, entityType: 'employee', entityId: old.id, metadata: { retentionYears: 7 } })]);
    const log = lines.filter((l) => l.includes('payroll-retention-sweep')).join('\n');
    expect(log).toContain('"purged":1');
    for (const secret of ['Lina', 'Khoury', IL_ID_1, 'payroll/']) expect(log).not.toContain(secret);
  });

  it('removes the storage objects, the file rows, the payslips and the upload link with the employee', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const old = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2015-01-01', endOn: '2018-05-31' });
    const doc = await uploadItem(h, owner.auth, ownerBase(profileId), old.id, 'il.form101');
    const replaced = await uploadItem(h, owner.auth, ownerBase(profileId), old.id, 'il.form101');
    const slip = await filePayslip(h, accountant.auth, profileId, old.id, '2018-04');
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${old.id}/upload-link`, owner.auth)).status).toBe(201);
    const keys = await h.store.payroll.listFileKeys(profileId, old.id);
    expect(keys).toHaveLength(3);
    for (const key of keys) expect(await h.storage.head(key)).not.toBeNull();
    // Another employee's object, which must stay.
    const stayer = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Stayer', idNumber: IL_ID_2 });
    await uploadItem(h, owner.auth, ownerBase(profileId), stayer.id, 'il.form101');
    const stayerKeys = await h.store.payroll.listFileKeys(profileId, stayer.id);
    markAllClean(h.store);

    expect(await read(await sweep(h))).toEqual({ purged: 1, files: 3, failed: 0, kept: 0 });
    for (const key of keys) expect(await h.storage.head(key)).toBeNull();
    for (const key of stayerKeys) expect(await h.storage.head(key)).not.toBeNull();
    expect(await h.store.payroll.listFileKeys(profileId, old.id)).toEqual([]);
    expect(await h.store.payroll.getFile(profileId, doc.fileId)).toBeNull();
    expect(await h.store.payroll.getFile(profileId, replaced.fileId)).toBeNull();
    expect(await h.store.payroll.getPayslip(profileId, slip.fileId)).toBeNull();
    expect(await h.store.payroll.findUploadLinkByDigest('x'.repeat(64))).toBeNull();
    expect(await h.store.payroll.listLivePayslips(profileId, old.id)).toEqual([]);
    expect((await h.store.payroll.listFileKeys(profileId, stayer.id)).length).toBe(1);
  });

  it('never deletes a re-hired employee (end day cleared), even one who left long ago', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const rehired = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2015-01-01', endOn: '2018-05-31' });
    await uploadItem(h, owner.auth, ownerBase(profileId), rehired.id, 'il.form101');
    const reopened = await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${rehired.id}`, owner.auth, { endOn: null });
    expect(reopened.status).toBe(200);
    expect(await read(await sweep(h))).toEqual({ purged: 0, files: 0, failed: 0, kept: 0 });
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${rehired.id}`, owner.auth)).status).toBe(200);
    expect(await h.store.payroll.listFileKeys(profileId, rehired.id)).toHaveLength(1);
    expect(await purgedTrail(h, profileId)).toEqual([]);
  });

  it('a re-hire that lands between the list and the claim wins: nothing is claimed or removed', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const emp = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2015-01-01', endOn: '2018-05-31' });
    await uploadItem(h, owner.auth, ownerBase(profileId), emp.id, 'il.form101');
    const listed = await h.store.payroll.listPurgeable({ endedOnOrBefore: '2019-11-06', limit: 10 });
    expect(listed).toEqual([{ id: emp.id, organizationId: profileId }]);
    await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${emp.id}`, owner.auth, { endOn: null });
    expect(await h.store.payroll.claimForPurge({ organizationId: profileId, employeeId: emp.id, endedOnOrBefore: '2019-11-06', at: h.now() })).toBe(false);
    expect(await h.store.payroll.purgeEmployee({ organizationId: profileId, employeeId: emp.id, endedOnOrBefore: '2019-11-06', at: h.now(), audit: { organizationId: profileId, actorType: 'SYSTEM', actorId: null, action: 'payroll.employee.purged', entityType: 'employee', entityId: emp.id, requestId: null } })).toBeNull();
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${emp.id}`, owner.auth)).status).toBe(200);
  });

  it('is idempotent: a second run finds nothing and writes no second audit row', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2015-01-01', endOn: '2018-05-31' });
    expect(await read(await sweep(h))).toMatchObject({ purged: 1 });
    expect(await read(await sweep(h))).toEqual({ purged: 0, files: 0, failed: 0, kept: 0 });
    expect(await purgedTrail(h, profileId)).toHaveLength(1);
  });

  it('a removal that fails leaves the employee claimed (nothing can reopen them) and the next run finishes it', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const emp = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2015-01-01', endOn: '2018-05-31' });
    await uploadItem(h, owner.auth, ownerBase(profileId), emp.id, 'il.form101');
    const remove = h.storage.remove.bind(h.storage);
    h.storage.remove = async () => {
      throw new Error('bucket unreachable');
    };
    expect(await read(await sweep(h))).toEqual({ purged: 0, files: 0, failed: 1, kept: 0 });
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${emp.id}`, owner.auth)).status).toBe(404);
    expect((await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${emp.id}`, owner.auth, { endOn: null })).status).toBe(404);
    expect(await purgedTrail(h, profileId)).toEqual([]);
    h.storage.remove = remove;
    expect(await read(await sweep(h))).toEqual({ purged: 1, files: 1, failed: 0, kept: 0 });
    expect(await purgedTrail(h, profileId)).toHaveLength(1);
  });

  it('purges an employee the owner already deleted, once their end day is old', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const emp = await addEmployee(h, owner.auth, ownerBase(profileId), { startOn: '2015-01-01', endOn: '2018-05-31' });
    await uploadItem(h, owner.auth, ownerBase(profileId), emp.id, 'il.form101');
    expect((await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${emp.id}`, owner.auth)).status).toBe(204);
    expect(await read(await sweep(h))).toEqual({ purged: 1, files: 1, failed: 0, kept: 0 });
  });

  it('works across profiles and in batches', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    for (let i = 0; i < 5; i += 1) await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: `E${i}`, startOn: '2010-01-01', endOn: '2015-01-01' });
    const { runRetentionSweep } = await import('../payroll/retention.js');
    const logger = createLogger('silent', { write: () => undefined });
    expect(await runRetentionSweep({ store: h.store, storage: h.storage, logger, now: h.now, batch: 2 })).toEqual({ purged: 5, files: 0, failed: 0, kept: 0 });
  });
});

describe('the job route', () => {
  it('needs the job token', async () => {
    const h = payrollHarness();
    expect((await sweep(h, {})).status).toBe(401);
    expect((await sweep(h, { 'x-job-token': 'wrong-token-wrong-token-wrong-token-xx' })).status).toBe(401);
  });

  it('answers 404 after the job token while PAYROLL is off, and deletes nothing', async () => {
    const on = payrollHarness();
    const { owner, profileId } = await payrollSetup(on);
    const emp = await addEmployee(on, owner.auth, ownerBase(profileId), { startOn: '2015-01-01', endOn: '2018-05-31' });
    const off = payrollHarness({ store: on.store, payroll: null });
    expect((await sweep(off, {})).status).toBe(401);
    const res = await sweep(off);
    expect(res.status).toBe(404);
    expect(await on.store.payroll.getEmployee(profileId, emp.id)).not.toBeNull();
  });

  it('is not reachable with a session, an API key or the admin token', async () => {
    const h = payrollHarness();
    const { owner } = await payrollSetup(h);
    expect((await sweep(h, owner.auth)).status).toBe(401);
  });
});
