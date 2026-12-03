import { describe, expect, it } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { read } from './helpers/accountants.js';
import { addEmployee, apiKeyOn, call, clientBase, ownerBase, payrollHarness, payrollSetup, uploadItem } from './helpers/payroll.js';

/**
 * MUT-992 (ADR-396 d3, d4): an employee's documents. Each checklist item holds one current file that goes through the
 * attachments pipeline (signed PUT, verified on complete, MUT-56 scan, 60-second signed downloads pinned to the scanned
 * version). Every upload, view, download and status change is audited with ids and item keys only.
 */

/** Oldest first (the store lists newest first). */
const actions = async (h: ReturnType<typeof payrollHarness>, profileId: string) => (await h.store.audit.listByOrganization(profileId, 200)).filter((e) => e.action.startsWith('payroll.document.')).reverse();

describe('uploading', () => {
  it('start → PUT → complete: the item is UPLOADED with its file, audited, metered', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const start = await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/uploads`, owner.auth, { filename: 'form-101-lina-khoury.pdf', mimeType: 'application/pdf', sizeBytes: 4096 });
    expect(start.status).toBe(201);
    const started = await read(start);
    expect(started.upload).toMatchObject({ method: 'PUT', headers: { 'Content-Type': 'application/pdf' } });
    const row = (await h.store.payroll.getFile(profileId, started.fileId))!;
    // The key holds ids only, under the profile's prefix (the purge empties it).
    expect(row.storageKey).toBe(`org/${profileId}/payroll/${started.fileId}`);
    expect(started.upload.url).not.toContain('lina');

    const early = await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/uploads/${started.fileId}/complete`, owner.auth, {});
    expect(early.status).toBe(422);
    expect((await read(early)).error.details).toMatchObject({ reason: 'UPLOAD_INCOMPLETE' });

    h.storage.put(row.storageKey, { sizeBytes: 4096, contentType: 'application/pdf' });
    const done = await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/uploads/${started.fileId}/complete`, owner.auth, {});
    expect(done.status).toBe(200);
    expect(await read(done)).toMatchObject({ key: 'il.form101', status: 'UPLOADED', file: { id: started.fileId, mimeType: 'application/pdf', sizeBytes: 4096, scanStatus: 'PENDING' }, statusByUserId: owner.userId });
    // A repeat changes nothing and writes nothing more.
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/uploads/${started.fileId}/complete`, owner.auth, {})).status).toBe(200);
    const uploaded = (await actions(h, profileId)).filter((e) => e.action === 'payroll.document.uploaded');
    expect(uploaded).toEqual([expect.objectContaining({ actorType: 'USER', actorId: owner.userId, entityType: 'employee_document', entityId: started.fileId, metadata: { employeeId: employee.id, itemKey: 'il.form101', replaced: false, as: 'owner' } })]);
    expect(JSON.stringify(uploaded)).not.toContain('lina');
    // MUT-735: metered once, by kind and a code; no name, file name or amount.
    const events = (h.store.usage as unknown as { allEvents(): Array<Record<string, unknown>> }).allEvents().filter((e) => e.kind === 'EMPLOYEE_DOCUMENT_UPLOADED');
    expect(events).toEqual([expect.objectContaining({ kind: 'EMPLOYEE_DOCUMENT_UPLOADED', detail: 'OWNER', entityKey: started.fileId, organizationId: profileId, actorUserId: owner.userId })]);
  });

  it('a second upload replaces the first: the old file stays, deleted, in the trail', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const first = await uploadItem(h, owner.auth, ownerBase(profileId), employee.id, 'il.id_card');
    const second = await uploadItem(h, accountant.auth, clientBase(profileId), employee.id, 'il.id_card', { filename: 'id.jpg', mimeType: 'image/jpeg', sizeBytes: 1000 });
    expect(second.res.status).toBe(200);
    expect((await read(second.res)).file.id).toBe(second.fileId);
    expect(await h.store.payroll.getFile(profileId, first.fileId)).toBeNull();
    const uploaded = (await actions(h, profileId)).filter((e) => e.action === 'payroll.document.uploaded');
    expect(uploaded.map((e) => [e.actorId, e.metadata?.replaced, e.metadata?.as])).toEqual([
      [owner.userId, false, 'owner'],
      [accountant.userId, true, 'accountant'],
    ]);
  });

  it('refuses a type, a size and a filename the rules do not allow; HEIC is allowed', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const path = `${ownerBase(profileId)}/employees/${employee.id}/items/il.id_card/uploads`;
    expect((await call(h, 'POST', path, owner.auth, { filename: 'a.gif', mimeType: 'image/gif', sizeBytes: 10 })).status).toBe(422);
    expect((await call(h, 'POST', path, owner.auth, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 15 * 1024 * 1024 + 1 })).status).toBe(422);
    const named = await call(h, 'POST', path, owner.auth, { filename: '../etc/passwd', mimeType: 'application/pdf', sizeBytes: 10 });
    expect((await read(named)).error.details).toMatchObject({ reason: 'FILENAME_INVALID' });
    expect((await call(h, 'POST', path, owner.auth, { filename: 'photo.heic', mimeType: 'image/heic', sizeBytes: 3_000_000 })).status).toBe(201);
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/items/il.unknown/uploads`, owner.auth, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 })).status).toBe(404);
  });

  it('a file of another employee or item can not be completed onto this one', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const a = await addEmployee(h, owner.auth, ownerBase(profileId));
    const b = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Other' });
    const started = await read(await call(h, 'POST', `${ownerBase(profileId)}/employees/${a.id}/items/il.form101/uploads`, owner.auth, { filename: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 10 }));
    const row = (await h.store.payroll.getFile(profileId, started.fileId))!;
    h.storage.put(row.storageKey, { sizeBytes: 10, contentType: 'application/pdf' });
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${b.id}/items/il.form101/uploads/${started.fileId}/complete`, owner.auth, {})).status).toBe(404);
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${a.id}/items/il.form101/uploads/${started.fileId}/complete`, owner.auth, {})).status).toBe(200);
  });
});

describe('downloading', () => {
  it('only once scanned clean; a 60-second link pinned to the scanned version; viewed and downloaded audited apart', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const { fileId } = await uploadItem(h, owner.auth, ownerBase(profileId), employee.id, 'il.contract');
    const path = `${ownerBase(profileId)}/employees/${employee.id}/items/il.contract/download`;
    const early = await call(h, 'GET', path, owner.auth);
    expect(early.status).toBe(422);
    expect((await read(early)).error.details).toMatchObject({ reason: 'ATTACHMENT_NOT_READY', scanStatus: 'PENDING' });

    await markAllClean(h.store);
    const res = await call(h, 'GET', path, owner.auth);
    expect(res.status).toBe(200);
    const link = await read(res);
    expect(new Date(link.expiresAt).getTime() - h.now().getTime()).toBe(60_000);
    expect(link.url).toContain(`org/${profileId}/payroll/${fileId}`);
    expect(link.url).toContain('generation=');
    const inline = await read(await call(h, 'GET', `${clientBase(profileId)}/employees/${employee.id}/items/il.contract/download?disposition=inline`, accountant.auth));
    expect(inline.url).toContain('disposition=inline');

    const rows = (await actions(h, profileId)).filter((e) => e.action === 'payroll.document.downloaded' || e.action === 'payroll.document.viewed');
    expect(rows.map((e) => [e.action, e.actorId, e.metadata])).toEqual([
      ['payroll.document.downloaded', owner.userId, { employeeId: employee.id, itemKey: 'il.contract', as: 'owner' }],
      ['payroll.document.viewed', accountant.userId, { employeeId: employee.id, itemKey: 'il.contract', as: 'accountant' }],
    ]);
  });

  it('an item with no file is 404', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/download`, owner.auth)).status).toBe(404);
  });

  it('no bucket: 503 ATTACHMENTS_NOT_CONFIGURED', async () => {
    const h = payrollHarness({ attachments: null });
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const res = await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/uploads`, owner.auth, { filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 });
    expect(res.status).toBe(503);
  });
});

describe('checklist status', () => {
  it('Confirmed needs a file; Not applicable does not; reopening returns to Uploaded or Pending; each change audited', async () => {
    const h = payrollHarness();
    const { owner, profileId, accountant } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const item = (key: string) => `${ownerBase(profileId)}/employees/${employee.id}/items/${key}`;
    const noFile = await call(h, 'PATCH', item('il.form101'), owner.auth, { status: 'CONFIRMED' });
    expect(noFile.status).toBe(409);
    expect((await read(noFile)).error.details).toEqual({ reason: 'NO_FILE' });
    expect(await read(await call(h, 'PATCH', item('il.work_permit'), owner.auth, { status: 'NOT_APPLICABLE' }))).toMatchObject({ status: 'NOT_APPLICABLE' });
    expect(await read(await call(h, 'PATCH', item('il.work_permit'), owner.auth, { status: 'PENDING' }))).toMatchObject({ status: 'PENDING' });
    await uploadItem(h, owner.auth, ownerBase(profileId), employee.id, 'il.form101');
    const confirmed = await read(await call(h, 'PATCH', `${clientBase(profileId)}/employees/${employee.id}/items/il.form101`, accountant.auth, { status: 'CONFIRMED' }));
    expect(confirmed).toMatchObject({ status: 'CONFIRMED', statusByUserId: accountant.userId });
    expect(await read(await call(h, 'PATCH', item('il.form101'), owner.auth, { status: 'PENDING' }))).toMatchObject({ status: 'UPLOADED' });
    expect((await call(h, 'PATCH', item('il.nope'), owner.auth, { status: 'CONFIRMED' })).status).toBe(404);
    const changes = (await actions(h, profileId)).filter((e) => e.action === 'payroll.document.status_changed');
    expect(changes.map((e) => e.metadata)).toEqual([
      { itemKey: 'il.work_permit', status: 'NOT_APPLICABLE', as: 'owner' },
      { itemKey: 'il.work_permit', status: 'PENDING', as: 'owner' },
      { itemKey: 'il.form101', status: 'CONFIRMED', as: 'accountant' },
      { itemKey: 'il.form101', status: 'PENDING', as: 'owner' },
    ]);
    const list = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees`, owner.auth));
    expect(list.items[0].checklist).toEqual({ required: 4, done: 1 });
  });
});

describe('payroll files are never attachments (ADR-396)', () => {
  it('/v1/attachments neither lists, reads, serves nor deletes them, and the attachments store does not see them', async () => {
    const h = payrollHarness();
    const { owner, profileId } = await payrollSetup(h);
    const employee = await addEmployee(h, owner.auth, ownerBase(profileId));
    const { fileId } = await uploadItem(h, owner.auth, ownerBase(profileId), employee.id, 'il.form101');
    await markAllClean(h.store);
    expect(await h.store.attachments.getById(profileId, fileId)).toBeNull();
    expect(await h.store.attachments.softDelete(profileId, fileId, h.now())).toBeNull();
    expect(await h.store.attachments.complete(profileId, fileId, h.now())).toBeNull();
    expect((await h.store.attachments.list(profileId, {}, { limit: 50, cursor: null })).items).toEqual([]);
    const key = await apiKeyOn(h);
    expect((await h.app.request(`/v1/attachments/${fileId}/download`, { headers: key })).status).toBe(404);
    // Still there for payroll.
    expect((await h.store.payroll.getFile(profileId, fileId))?.scanStatus).toBe('CLEAN');
  });
});
