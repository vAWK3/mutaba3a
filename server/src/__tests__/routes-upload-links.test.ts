import { describe, expect, it } from 'vitest';
import { markAllClean } from '../attachments/__tests__/scan-support.js';
import { SlidingWindowRateLimiter } from '../rate-limit.js';
import { json, read, SAME_ORIGIN } from './helpers/accountants.js';
import { addEmployee, call, clientBase, IL_ID_1, ownerBase, payrollHarness, payrollSetup, type PayrollHarness } from './helpers/payroll.js';

/**
 * MUT-993 (epic MUT-989, ADR-396): an employee's upload link. Made by the owner or the accountant (one live link per
 * employee); its holder sees the first name and the items, uploads onto open items, and reads nothing back. Every
 * refusal of a token is the same 404; each upload is audited as GUEST_LINK.
 */

const guest = (h: PayrollHarness, path: string, body: unknown, headers: Record<string, string> = SAME_ORIGIN) => h.app.request(`/v1/upload-links${path}`, json(body, headers));

async function withLink(h: PayrollHarness, door: 'owner' | 'accountant' = 'owner') {
  const { owner, profileId, accountant } = await payrollSetup(h);
  const base = door === 'owner' ? ownerBase(profileId) : clientBase(profileId);
  const who = door === 'owner' ? owner : accountant;
  const employee = await addEmployee(h, who.auth, base, { idNumber: IL_ID_1, position: 'Cashier' });
  const res = await call(h, 'POST', `${base}/employees/${employee.id}/upload-link`, who.auth, {});
  expect(res.status).toBe(201);
  const { token, expiresAt } = await read(res);
  return { owner, accountant, profileId, employee, token: token as string, expiresAt: expiresAt as string, base, who };
}

/** Starts, PUTs and completes an upload through the link. */
async function guestUpload(h: PayrollHarness, token: string, itemKey: string, file = { filename: 'my-id-photo.jpg', mimeType: 'image/jpeg', sizeBytes: 1234 }) {
  const started = await guest(h, '/uploads', { token, itemKey, ...file });
  if (started.status !== 201) return { started, done: null, fileId: null };
  const { fileId, upload } = await read(started);
  // The memory bucket's signed URL is memory://upload/<key>?expires=…: "uploading" is putting the object at <key>.
  const url = upload.url as string;
  h.storage.put(url.slice('memory://upload/'.length, url.indexOf('?')), { sizeBytes: file.sizeBytes, contentType: file.mimeType });
  const done = await guest(h, '/uploads/complete', { token, itemKey, fileId });
  return { started, done, fileId: fileId as string };
}

const sameError = async (res: Response) => {
  const body = await read(res);
  delete body.error.requestId;
  return { status: res.status, body };
};

describe('making a link', () => {
  it('owner and accountant make one; the token is shown once, its digest kept; 14 days; audited', async () => {
    const h = payrollHarness();
    const { profileId, employee, token, expiresAt, owner } = await withLink(h);
    expect(token).toMatch(/^[A-Za-z0-9_-]{43}$/);
    expect(new Date(expiresAt).getTime() - h.now().getTime()).toBe(14 * 86_400_000);
    const detail = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${employee.id}`, owner.auth));
    expect(detail.uploadLink).toMatchObject({ expiresAt, expired: false, uploadsCount: 0, lastUsedAt: null, createdByUserId: owner.userId });
    expect(JSON.stringify(detail)).not.toContain(token);
    const link = await h.store.payroll.currentUploadLink(profileId, employee.id);
    expect(link!.tokenDigest).toMatch(/^[0-9a-f]{64}$/);
    expect(JSON.stringify(link)).not.toContain(token);
    const created = (await h.store.audit.listByOrganization(profileId, 50)).filter((e) => e.action === 'payroll.link.created');
    expect(created).toEqual([expect.objectContaining({ actorType: 'USER', actorId: owner.userId, entityType: 'employee_upload_link', entityId: link!.id, metadata: { employeeId: employee.id, as: 'owner' } })]);
    const acc = await withLink(payrollHarness(), 'accountant');
    expect(acc.token).toMatch(/^[A-Za-z0-9_-]{43}$/);
  });

  it('a new link revokes the previous one in the same step; revoking stops it at once', async () => {
    const h = payrollHarness();
    const { profileId, employee, token: first, owner } = await withLink(h);
    const second = (await read(await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/upload-link`, owner.auth, {}))).token;
    expect((await guest(h, '/check', { token: first })).status).toBe(404);
    expect((await guest(h, '/check', { token: second })).status).toBe(200);
    expect((await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${employee.id}/upload-link`, owner.auth)).status).toBe(204);
    expect((await guest(h, '/check', { token: second })).status).toBe(404);
    expect((await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${employee.id}/upload-link`, owner.auth)).status).toBe(204);
    const revoked = (await h.store.audit.listByOrganization(profileId, 50)).filter((e) => e.action === 'payroll.link.revoked').map((e) => e.metadata?.reason);
    expect(revoked.sort()).toEqual(['replaced', 'revoked']);
    expect((await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${employee.id}`, owner.auth))).uploadLink).toBeNull();
  });

  it('only through the doors: a stranger and an unknown employee are 404', async () => {
    const h = payrollHarness();
    const { profileId, owner } = await withLink(h);
    const { person } = await import('./helpers/accountants.js');
    const stranger = await person(h);
    const employee = (await h.store.payroll.listEmployees(profileId))[0]!;
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/upload-link`, stranger.auth, {})).status).toBe(404);
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/00000000-0000-4000-8000-000000000000/upload-link`, owner.auth, {})).status).toBe(404);
  });
});

describe('what the holder sees', () => {
  it('the first name and the items, PENDING or DONE; nothing else of the employee', async () => {
    const h = payrollHarness();
    const { token, profileId, employee, owner } = await withLink(h);
    await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${employee.id}/items/il.work_permit`, owner.auth, { status: 'NOT_APPLICABLE' });
    const res = await guest(h, '/check', { token });
    expect(res.status).toBe(200);
    const body = await read(res);
    expect(Object.keys(body).sort()).toEqual(['firstName', 'items', 'locale']);
    expect(body).toMatchObject({ firstName: 'Lina', locale: 'ar' });
    expect(body.items.map((i: { key: string; status: string }) => [i.key, i.status])).toContainEqual(['il.work_permit', 'DONE']);
    expect(body.items[1]).toEqual({ key: 'il.form101', group: 'START', required: true, names: { ar: 'نموذج 101', en: 'Form 101', he: 'טופס 101' }, status: 'PENDING' });
    const text = JSON.stringify(body);
    for (const hidden of ['Khoury', IL_ID_1, '6782', 'Cashier', employee.id, profileId]) expect(text).not.toContain(hidden);
  });

  it('cannot read anything back: the token opens no payroll GET, as a bearer or anywhere else', async () => {
    const h = payrollHarness();
    const { token, profileId, employee } = await withLink(h);
    await guestUpload(h, token, 'il.form101');
    await markAllClean(h.store);
    const bearer = { authorization: `Bearer ${token}` };
    for (const base of [ownerBase(profileId), clientBase(profileId)]) {
      for (const path of ['/employees', `/employees/${employee.id}`, `/employees/${employee.id}/items/il.form101/download`]) {
        const res = await call(h, 'GET', `${base}${path}`, bearer);
        expect(`${path} ${res.status}`).toBe(`${path} 401`);
      }
    }
    // The public routes answer nothing of a file: the upload answers a key and DONE.
    const again = await guestUpload(h, token, 'il.id_card');
    expect(await read(again.done!)).toEqual({ key: 'il.id_card', status: 'DONE' });
  });
});

describe('uploading through the link', () => {
  it('lands on the item as Uploaded, counts on the link, audited GUEST_LINK, metered, scanned before anyone downloads', async () => {
    const h = payrollHarness();
    const { token, profileId, employee, owner } = await withLink(h);
    const { started, done, fileId } = await guestUpload(h, token, 'il.form101');
    expect(started.status).toBe(201);
    expect(done!.status).toBe(200);
    const detail = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${employee.id}`, owner.auth));
    const item = detail.items.find((i: { key: string }) => i.key === 'il.form101');
    expect(item).toMatchObject({ status: 'UPLOADED', statusByUserId: null, file: { id: fileId, scanStatus: 'PENDING' } });
    expect(detail.uploadLink).toMatchObject({ uploadsCount: 1, lastUsedAt: h.now().toISOString() });
    const link = await h.store.payroll.currentUploadLink(profileId, employee.id);
    const used = (await h.store.audit.listByOrganization(profileId, 50)).filter((e) => e.action === 'payroll.link.used');
    expect(used).toEqual([expect.objectContaining({ actorType: 'GUEST_LINK', actorId: link!.id, entityType: 'employee_document', entityId: fileId, metadata: { employeeId: employee.id, itemKey: 'il.form101', linkId: link!.id } })]);
    expect(JSON.stringify(used)).not.toContain('my-id-photo');
    const usage = (h.store.usage as unknown as { allEvents(): Array<Record<string, unknown>> }).allEvents().filter((e) => e.kind === 'EMPLOYEE_DOCUMENT_UPLOADED');
    expect(usage).toEqual([expect.objectContaining({ detail: 'LINK', entityKey: fileId, actorUserId: null })]);
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/download`, owner.auth)).status).toBe(422);
    await markAllClean(h.store);
    expect((await call(h, 'GET', `${ownerBase(profileId)}/employees/${employee.id}/items/il.form101/download`, owner.auth)).status).toBe(200);
  });

  it('an item the owner confirmed or marked not needed is closed to the link (409 ITEM_CLOSED)', async () => {
    const h = payrollHarness();
    const { token, profileId, employee, owner } = await withLink(h);
    await call(h, 'PATCH', `${ownerBase(profileId)}/employees/${employee.id}/items/il.work_permit`, owner.auth, { status: 'NOT_APPLICABLE' });
    const res = await guest(h, '/uploads', { token, itemKey: 'il.work_permit', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 });
    expect(res.status).toBe(409);
    expect((await read(res)).error.details).toEqual({ reason: 'ITEM_CLOSED' });
    expect((await guest(h, '/uploads', { token, itemKey: 'il.nope', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 })).status).toBe(404);
    expect((await guest(h, '/uploads', { token, itemKey: 'il.form101', filename: 'a.gif', mimeType: 'image/gif', sizeBytes: 10 })).status).toBe(422);
  });

  it('a file the link did not start for this employee cannot be completed through it', async () => {
    const h = payrollHarness();
    const { token, profileId, owner } = await withLink(h);
    const other = await addEmployee(h, owner.auth, ownerBase(profileId), { firstName: 'Other' });
    const started = await read(await call(h, 'POST', `${ownerBase(profileId)}/employees/${other.id}/items/il.form101/uploads`, owner.auth, { filename: 'x.pdf', mimeType: 'application/pdf', sizeBytes: 10 }));
    expect((await guest(h, '/uploads/complete', { token, itemKey: 'il.form101', fileId: started.fileId })).status).toBe(404);
  });
});

describe('refusals', () => {
  it('unknown, expired, revoked and a deleted employee\'s links all answer the same 404 LINK_NOT_USABLE', async () => {
    const h = payrollHarness();
    const { token, profileId, employee, owner } = await withLink(h);
    const unknown = await sameError(await guest(h, '/check', { token: 'A'.repeat(43) }));
    expect(unknown).toEqual({ status: 404, body: { error: { code: 'NOT_FOUND', message: 'This link can no longer be used', details: { reason: 'LINK_NOT_USABLE' } } } });

    h.setNow(new Date(h.now().getTime() + 14 * 86_400_000 + 1000));
    expect(await sameError(await guest(h, '/check', { token }))).toEqual(unknown);
    expect(await sameError(await guest(h, '/uploads', { token, itemKey: 'il.form101', filename: 'a.pdf', mimeType: 'application/pdf', sizeBytes: 10 }))).toEqual(unknown);

    const fresh = (await read(await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/upload-link`, owner.auth, {}))).token;
    await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${employee.id}/upload-link`, owner.auth);
    expect(await sameError(await guest(h, '/check', { token: fresh }))).toEqual(unknown);

    const third = (await read(await call(h, 'POST', `${ownerBase(profileId)}/employees/${employee.id}/upload-link`, owner.auth, {}))).token;
    await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${employee.id}`, owner.auth);
    expect(await sameError(await guest(h, '/check', { token: third }))).toEqual(unknown);
  });

  it('another site is refused; a short or missing token is a validation error, never a lookup', async () => {
    const h = payrollHarness();
    const { token } = await withLink(h);
    expect((await guest(h, '/check', { token }, { origin: 'https://evil.example' })).status).toBe(403);
    expect((await guest(h, '/check', { token: 'short' })).status).toBe(422);
    expect((await guest(h, '/check', {})).status).toBe(422);
  });

  it('rate limits: per client address, and per link', async () => {
    const ip = payrollHarness({ uploadLinkIpLimiter: new SlidingWindowRateLimiter(2, 3_600_000) });
    const a = await withLink(ip);
    expect((await guest(ip, '/check', { token: a.token })).status).toBe(200);
    expect((await guest(ip, '/check', { token: 'B'.repeat(43) })).status).toBe(404);
    const limited = await guest(ip, '/check', { token: a.token });
    expect(limited.status).toBe(429);
    expect(limited.headers.get('retry-after')).toBeTruthy();

    const perLink = payrollHarness({ uploadLinkLimiter: new SlidingWindowRateLimiter(1, 3_600_000) });
    const b = await withLink(perLink);
    expect((await guest(perLink, '/check', { token: b.token })).status).toBe(200);
    expect((await guest(perLink, '/check', { token: b.token })).status).toBe(429);
  });

  it('PAYROLL off: every link route, public or not, answers 404', async () => {
    const h = payrollHarness({ payroll: null });
    const { owner, profileId } = await payrollSetup(h);
    const id = '00000000-0000-4000-8000-000000000000';
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${id}/upload-link`, owner.auth, {})).status).toBe(404);
    expect((await call(h, 'DELETE', `${clientBase(profileId)}/employees/${id}/upload-link`, owner.auth)).status).toBe(404);
    for (const path of ['/check', '/uploads', '/uploads/complete']) expect((await guest(h, path, { token: 'A'.repeat(43) })).status).toBe(404);
  });
});

describe('logs (AC5)', () => {
  it('neither the token, its digest nor what the employee sends reaches a log line', async () => {
    const { createLogger } = await import('../logger.js');
    const lines: string[] = [];
    const h = payrollHarness({ logger: createLogger('trace', { write: (line: string) => void lines.push(line) }) });
    const { token, profileId, employee } = await withLink(h);
    await guest(h, '/check', { token });
    await guestUpload(h, token, 'il.form101');
    await guest(h, '/check', { token: 'C'.repeat(43) });
    const digest = (await h.store.payroll.currentUploadLink(profileId, employee.id))!.tokenDigest;
    expect(lines.length).toBeGreaterThan(0);
    for (const line of lines) {
      for (const secret of [token, digest, 'my-id-photo', 'Khoury', IL_ID_1]) expect(line).not.toContain(secret);
    }
  });
});
