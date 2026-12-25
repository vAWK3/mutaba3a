import { describe, expect, it } from 'vitest';
import { loadSnapshot } from '../books-check/snapshot.js';
import type { DocumentSigner } from '../issuing/pdf/sign/index.js';
import { devSigningAuthority } from '../issuing/pdf/sign/keys.js';
import { localTimestamper } from '../issuing/pdf/sign/timestamp.js';
import { memoryForm101Events } from '../payroll/form101/events.js';
import { signEmployerField } from '../payroll/form101/signer.js';
import { MemorySmsTransport } from '../sms/transports/memory.js';
import { businessOf, json, person, read, SAME_ORIGIN, type Person } from './helpers/accountants.js';
import { addEmployee, call, clientBase, ownerBase, payrollHarness, payrollSetup, TEST_VAULT, type PayrollHarness } from './helpers/payroll.js';

/**
 * MUT-1903 (story MUT-1887, ADR-546 d6–d7): the employer's review of a sent Form 101: the queue, the audited read with
 * masked IDs, U (the employer's own signed upload, verified against the to-sign bytes), A (signed in the app, with the
 * time-stamp authority down), reject, the archive, the accountant's door, the notice, the Books check's R15.
 */
const KNOWN_ID = '123456782';
const SESSION = 'x-form101-session';
const PASSWORD = 'a long enough passcode';
const EMPLOYEE_PART = { hasIlId: true, idNumber: KNOWN_ID, lastName: 'Khoury', firstName: 'Lina', birthDate: '1990-04-01', street: 'Herzl', houseNumber: '5', city: 'Haifa', phone: '048123456', mobile: '0521234567', sex: 'F', maritalStatus: 'SINGLE', ilResident: true, kibbutzMember: 'NO' };

async function harness(signing: { kind: 'upload' | 'inApp'; documentSigner?: DocumentSigner } = { kind: 'upload' }, accountantOffice = false) {
  const dev = await devSigningAuthority();
  const sms = new MemorySmsTransport();
  const events = memoryForm101Events();
  const h = payrollHarness({ payroll: { vault: TEST_VAULT, form101: true, form101Signing: { kind: signing.kind, trustAnchors: [dev.root.chain.at(-1)!], retryDelaysMs: [1] } }, form101Sms: { transport: sms, senderId: 'MTB3A' }, form101Events: events, accountantOffice, ...(signing.documentSigner ? { documentSigner: signing.documentSigner } : {}) });
  return { h, sms, events, dev };
}

const pub = (h: PayrollHarness, path: string, body: unknown, session?: string, method = 'POST') => h.app.request(`/v1/form-101/${path}`, json(body, { ...SAME_ORIGIN, ...(session ? { [SESSION]: session } : {}) }, method));
const lastCode = (sms: MemorySmsTransport) => /(\d{6})/.exec(sms.sent.at(-1)!.text)![1]!;

/** The employer, an employee, and a form the employee sent (EMPLOYEE_SIGNED). */
async function sentForm(h: PayrollHarness, sms: MemorySmsTransport) {
  const { owner, profileId, accountant } = await payrollSetup(h);
  await h.store.issuing.putIssuer(profileId, { legalName: 'Studio Haddad', vatId: '123456782', dealerType: 'LICENSED', vatIdScheme: 'IL_TAX_ID', country: 'IL', address: 'Herzl 1', city: 'Haifa', phone: '04-8000000', email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, accent: null, signLine: false, signerName: null, defaultDocumentsPreference: 'ON_PAYMENT' }, null, h.now());
  await h.store.taxIdentities.put(profileId, { legalName: 'Studio Haddad', tradeName: null, businessType: 'LICENSED', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: '912345678', vatFileNumber: null, fieldChanges: {}, answered: null }, (await h.store.taxIdentities.get(profileId))?.version ?? null, h.now());
  const employee = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: KNOWN_ID, firstName: 'Lina', lastName: 'Khoury', startOn: '2020-01-01' });
  const employeeId = employee.id as string;
  const year = h.now().getUTCFullYear();
  const { token } = await read(await call(h, 'POST', `${ownerBase(profileId)}/employees/${employeeId}/form-101/invitations`, owner.auth, { taxYear: year, contact: '0521234567' }));
  await pub(h, 'code', { token });
  const setup = await read(await pub(h, 'sign-in', { token, code: lastCode(sms) }));
  const session = (await read(await pub(h, 'passcode', { password: PASSWORD }, setup.session))).session as string;
  await pub(h, 'draft', {}, session);
  for (const [part, value] of [['B', EMPLOYEE_PART], ['D', { startDate: `${year}-01-01`, salaryType: 'MONTHLY' }], ['E', { has: 'NO' }]] as const) await pub(h, `parts/${part}`, { value }, session, 'PUT');
  const started = await read(await pub(h, 'attachments', { kind: 'ID_CARD', filename: 'id.jpg', mimeType: 'image/jpeg', sizeBytes: 1234 }, session));
  const url = started.upload.url as string;
  h.storage.put(url.slice('memory://upload/'.length, url.indexOf('?')), { sizeBytes: 1234, contentType: 'image/jpeg' });
  await pub(h, 'attachments/complete', { kind: 'ID_CARD', fileId: started.fileId }, session);
  const locked = await read(await pub(h, 'lock', { password: PASSWORD, declarationAccepted: true, locale: 'ar' }, session));
  expect(locked.version.status).toBe('EMPLOYEE_SIGNED');
  return { owner, accountant, profileId, employeeId, versionId: locked.version.id as string, session, year, base: `${ownerBase(profileId)}/employees/${employeeId}/form-101` };
}

async function toSignBytes(h: PayrollHarness, profileId: string, versionId: string): Promise<Uint8Array> {
  const v = (await h.store.form101.getVersion(profileId, versionId))!.version;
  const file = (await h.store.payroll.getFile(profileId, v.toSignPdfAttachmentId!))!;
  return h.storage.contents.get(file.storageKey)!;
}

const upload = (h: PayrollHarness, path: string, auth: Record<string, string>, bytes: Uint8Array) => h.app.request(path, { method: 'POST', headers: { ...auth, 'content-type': 'application/pdf' }, body: Buffer.from(bytes) });

describe('the queue and the read', () => {
  it('lists sent forms oldest first; the read is audited and masks IDs unless revealed (audited too)', async () => {
    const { h, sms } = await harness();
    const f = await sentForm(h, sms);
    const queue = await read(await call(h, 'GET', `${ownerBase(f.profileId)}/form-101/queue`, f.owner.auth));
    expect(queue).toMatchObject({ items: [{ versionId: f.versionId, employeeId: f.employeeId, firstName: 'Lina', lastName: 'Khoury', taxYear: f.year, versionNo: 1 }], next: null });
    // MUT-2542: it waits on the owner and, with the client's name, on the accountant; never with an ID number.
    const form = { source: 'form_101', filter: 'CHECK', count: 1, items: [{ action: 'CHECK', party: 'Lina Khoury', opens: { kind: 'FORM_101', id: f.versionId, params: { employeeId: f.employeeId, taxYear: String(f.year) } } }] };
    const mine = await read(await h.app.request('/v1/waiting', { headers: f.owner.on(f.profileId) }));
    expect(mine.groups.find((g: { source: string }) => g.source === 'form_101')).toMatchObject(form);
    const desk = await read(await h.app.request('/v1/clients/waiting', { headers: f.accountant.auth }));
    expect(desk.groups.find((g: { source: string }) => g.source === 'form_101')).toMatchObject({ ...form, items: [{ ...form.items[0], client: { profileId: f.profileId } }] });
    expect(JSON.stringify([mine, desk])).not.toContain(KNOWN_ID);
    const view = await read(await call(h, 'GET', `${f.base}/versions/${f.versionId}`, f.owner.auth));
    expect(view.data.employee.idNumber).toBe('•••••6782');
    expect(view.attachments).toEqual([expect.objectContaining({ kind: 'ID_CARD', row: null })]);
    expect(view.declaration.text).toContain('Studio Haddad');
    expect(view.signing).toBe('upload');
    expect((await read(await call(h, 'GET', `${f.base}/versions/${f.versionId}?reveal=true`, f.owner.auth))).data.employee.idNumber).toBe(KNOWN_ID);
    const doc = await call(h, 'GET', `${f.base}/versions/${f.versionId}/attachments/${view.attachments[0].id}/download`, f.owner.auth);
    expect(doc.status).toBe(200);
    const actions = (await h.store.audit.listByOrganization(f.profileId, 200)).map((e) => e.action);
    expect(actions).toEqual(expect.arrayContaining(['payroll.form101.viewed', 'payroll.form101.revealed', 'payroll.form101.document_opened']));
  });
});

describe('an accountant’s office (MUT-2574)', () => {
  it('a sent form waits on staff only while an owner lets them open clients’ payroll', async () => {
    const { h, sms } = await harness({ kind: 'upload' }, true);
    const f = await sentForm(h, sms);
    const officeId = await businessOf(h, f.accountant, 'Khoury Accounting');
    await h.store.accountantGrants.adoptOffice({ accountantUserId: f.accountant.userId, organizationId: officeId, at: h.now() });
    await h.store.features.grant({ userId: f.accountant.userId, feature: 'team_access', grantedBy: 'test', at: h.now(), audit: [] });
    const staff = await person(h);
    await h.store.memberships.grant(staff.userId, officeId, h.now());
    const scope = async (body: unknown) => expect((await h.app.request(`/v1/accountant-office/members/${staff.userId}/scope`, json(body, f.accountant.auth, 'PUT'))).status).toBe(200);
    await scope({ allClients: true });
    const waits = async (p: Person) => ((await read(await h.app.request('/v1/clients/waiting', { headers: p.auth }))).groups as Array<{ source: string }>).some((g) => g.source === 'form_101');
    expect([await waits(f.accountant), await waits(staff)]).toEqual([true, false]);
    await scope({ payroll: true });
    expect(await waits(staff)).toBe(true);
    await scope({ payroll: false });
    expect(await waits(staff)).toBe(false);
  });
});

describe('U: the employer signs with their own certificate', () => {
  it('accepts the to-sign file signed in an incremental update; the employee is told; the archive and the employee see it', async () => {
    const { h, sms, events, dev } = await harness();
    const f = await sentForm(h, sms);
    expect((await call(h, 'GET', `${f.base}/versions/${f.versionId}/pdf?file=to-sign`, f.owner.auth)).status).toBe(200);
    const signed = await signEmployerField(await toSignBytes(h, f.profileId, f.versionId), { reason: 'Employer', name: 'Studio Haddad', signedAt: new Date() }, dev.signer, localTimestamper(async () => dev.timestampAuthority));
    const res = await upload(h, `${f.base}/versions/${f.versionId}/signed`, f.owner.auth, signed);
    expect(res.status).toBe(200);
    expect(await read(res)).toMatchObject({ status: 'ACCEPTED', signatureMethod: 'UPLOAD' });
    expect(sms.sent.at(-1)!.text).toBe(`Studio Haddad: نموذج 101 لسنة ${f.year} قُبل.`);
    expect(events.events.at(-1)).toEqual({ name: 'form101_accepted', properties: { tax_year: f.year, method: 'upload' } });
    expect((await read(await call(h, 'GET', `${f.base}?taxYear=${f.year}`, f.owner.auth))).missing).toBe(false);
    expect((await call(h, 'GET', `${f.base}/versions/${f.versionId}/pdf?file=signed`, f.owner.auth)).status).toBe(200);
    expect((await read(await pub(h, 'draft', {}, f.session))).version.status).toBe('ACCEPTED');
    expect((await upload(h, `${f.base}/versions/${f.versionId}/signed`, f.owner.auth, signed)).status).toBe(409);
    expect((await read(await call(h, 'GET', `${ownerBase(f.profileId)}/form-101/queue`, f.owner.auth))).items).toEqual([]);
  });

  it('refuses another file and an unsigned one, and the form keeps waiting', async () => {
    const { h, sms } = await harness();
    const f = await sentForm(h, sms);
    const toSign = await toSignBytes(h, f.profileId, f.versionId);
    expect((await read(await upload(h, `${f.base}/versions/${f.versionId}/signed`, f.owner.auth, toSign))).error.details.reason).toBe('F101_WRONG_FILE');
    expect((await read(await upload(h, `${f.base}/versions/${f.versionId}/signed`, f.owner.auth, new Uint8Array(Buffer.from('not a pdf'))))).error.details.reason).toBe('MIME_TYPE_UNSUPPORTED');
    expect((await h.store.form101.getVersion(f.profileId, f.versionId))!.version.status).toBe('EMPLOYEE_SIGNED');
    expect((await call(h, 'POST', `${f.base}/versions/${f.versionId}/accept`, f.owner.auth, {})).status).toBe(404);
  });
});

describe('A: signed in the app', () => {
  it('signs with the issuing certificate on the employer’s behalf; the time-stamp authority down leaves it waiting', async () => {
    const { h, sms, events } = await harness({ kind: 'inApp' });
    const f = await sentForm(h, sms);
    expect((await read(await call(h, 'GET', '/v1/me', f.owner.auth))).user.features).toEqual(expect.arrayContaining(['form_101', 'form_101_sign_in_app']));
    const accepted = await call(h, 'POST', `${f.base}/versions/${f.versionId}/accept`, f.owner.auth, {});
    expect(accepted.status).toBe(200);
    expect(await read(accepted)).toMatchObject({ status: 'ACCEPTED', signatureMethod: 'IN_APP' });
    expect(events.events.at(-1)!.properties).toEqual({ tax_year: f.year, method: 'in_app' });

    const failing: DocumentSigner = { kind: 'dev', sign: async () => Promise.reject(new Error('TSA down')) };
    const down = await harness({ kind: 'inApp', documentSigner: failing });
    const g = await sentForm(down.h, down.sms);
    const res = await call(down.h, 'POST', `${g.base}/versions/${g.versionId}/accept`, g.owner.auth, {});
    expect(res.status).toBe(503);
    expect((await read(res)).error.details.reason).toBe('F101_SIGNING_PENDING');
    expect((await down.h.store.form101.getVersion(g.profileId, g.versionId))!.version.status).toBe('EMPLOYEE_SIGNED');
  });
});

describe('reject, versions and the accountant', () => {
  it('the accountant rejects with a reason (audited under their id); the employee is told and starts a new version from the rejected data', async () => {
    const { h, sms, events } = await harness();
    const f = await sentForm(h, sms);
    const clientVersion = `${clientBase(f.profileId)}/employees/${f.employeeId}/form-101/versions/${f.versionId}`;
    expect((await call(h, 'POST', `${clientVersion}/reject`, f.accountant.auth, { reason: ' ' })).status).toBe(422);
    const rejected = await read(await call(h, 'POST', `${clientVersion}/reject`, f.accountant.auth, { reason: 'ID photo unreadable' }));
    expect(rejected).toMatchObject({ status: 'REJECTED', rejectedReason: 'ID photo unreadable' });
    const audit = (await h.store.audit.listByOrganization(f.profileId, 200)).find((e) => e.action === 'payroll.form101.rejected')!;
    expect(audit).toMatchObject({ actorId: f.accountant.userId, metadata: expect.objectContaining({ as: 'accountant' }) });
    expect(JSON.stringify(audit)).not.toContain('unreadable');
    expect(sms.sent.at(-1)!.text).toBe(`Studio Haddad: نموذج 101 لسنة ${f.year} رُفض.`);
    expect(events.events.at(-1)).toEqual({ name: 'form101_rejected', properties: { tax_year: f.year } });
    const versions = await read(await pub(h, 'versions', {}, f.session));
    expect(versions.versions[0]).toMatchObject({ status: 'REJECTED', rejectedReason: 'ID photo unreadable' });
    const next = await read(await pub(h, 'new-version', {}, f.session));
    expect(next.version).toMatchObject({ versionNo: 2, status: 'DRAFT', carriedParts: ['B'] });
    expect(next.data.employee.idNumber).toBe(KNOWN_ID);
    const archive = await read(await call(h, 'GET', `${f.base}?taxYear=${f.year}`, f.owner.auth));
    expect(archive.versions.map((v: { versionNo: number; status: string }) => [v.versionNo, v.status])).toEqual([[2, 'DRAFT'], [1, 'REJECTED']]);
    expect(archive.missing).toBe(true);
  });
});

describe('Books check R15', () => {
  it('names the employee with no accepted form for the year, and not once it is accepted', async () => {
    const { h, sms, dev } = await harness();
    const f = await sentForm(h, sms);
    const org = (await h.store.organizations.getById(f.profileId))!;
    const source = { payroll: h.store.payroll, form101: h.store.form101 };
    const before = await loadSnapshot(h.store, org, h.now(), null, null, null, false, source);
    expect(before.snapshot.form101Missing).toEqual([expect.objectContaining({ employeeId: f.employeeId, taxYear: f.year })]);
    const signed = await signEmployerField(await toSignBytes(h, f.profileId, f.versionId), { reason: 'Employer', name: 'Studio Haddad', signedAt: new Date() }, dev.signer, null);
    expect((await upload(h, `${f.base}/versions/${f.versionId}/signed`, f.owner.auth, signed)).status).toBe(200);
    expect((await loadSnapshot(h.store, org, h.now(), null, null, null, false, source)).snapshot.form101Missing).toEqual([]);
    expect((await loadSnapshot(h.store, org, h.now(), null, null, null, false, null)).snapshot.form101Missing).toEqual([]);
  });
});
