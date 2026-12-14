import { createHash } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import pino from 'pino';
import { createLogger } from '../logger.js';
import { FakePushSender } from '../push/fake-sender.js';
import { createPushService } from '../push/service.js';
import { MemoryLedgerStore } from '../repositories/memory.js';
import { memoryForm101Events } from '../payroll/form101/events.js';
import { MemorySmsTransport } from '../sms/transports/memory.js';
import { businessOf, json, person, read, SAME_ORIGIN, shared } from './helpers/accountants.js';
import { addEmployee, call, clientBase, ownerBase, payrollHarness, payrollSetup, TEST_VAULT, type PayrollHarness } from './helpers/payroll.js';

/**
 * MUT-1902 (story MUT-1887, ADR-546 d5): the employee's Form 101 through the invitation, up to the lock. Integration over
 * the memory store: invite → code → passcode → draft (carry-over) → parts in order → documents → lock; the lockout; the
 * link alone shows nothing; the privacy grep; FORM_101 off answers 404.
 */
const KNOWN_ID = '123456782';
const SESSION = 'x-form101-session';
const PASSWORD = 'a long enough passcode';

function harness(over: { form101?: boolean } = {}) {
  const sms = new MemorySmsTransport();
  const events = memoryForm101Events();
  const lines: string[] = [];
  const logger = createLogger('trace', { write: (line: string) => void lines.push(line) });
  const h = payrollHarness({ payroll: { vault: TEST_VAULT, form101: over.form101 ?? true }, form101Sms: { transport: sms, senderId: 'MTB3A' }, form101Events: events, logger });
  return { h, sms, events, lines };
}

const pub = (h: PayrollHarness, path: string, body: unknown, session?: string, method = 'POST') => h.app.request(`/v1/form-101/${path}`, json(body, { ...SAME_ORIGIN, ...(session ? { [SESSION]: session } : {}) }, method));

async function employer(h: PayrollHarness) {
  const { owner, profileId, accountant } = await payrollSetup(h);
  await h.store.issuing.putIssuer(profileId, { legalName: 'Studio Haddad', vatId: '123456782', dealerType: 'LICENSED', vatIdScheme: 'IL_TAX_ID', country: 'IL', address: 'Herzl 1', city: 'Haifa', phone: '04-8000000', email: null, website: null, pricesIncludeVat: false, ink: 'BLACK', documentStyle: 'PROFESSIONAL', defaultLanguage: 'he', paymentTermsDays: null, bankDetails: null, footerNote: null, offerAfterSave: true, offerSendAfterIssue: false, accent: null, signLine: false, signerName: null, defaultDocumentsPreference: 'ON_PAYMENT' }, null, h.now());
  await h.store.taxIdentities.put(profileId, { legalName: 'Studio Haddad', tradeName: null, businessType: 'LICENSED', incomeTaxTrack: null, activity: 'SERVICES', companyNumber: null, withholdingFileNumber: '912345678', vatFileNumber: null, fieldChanges: {}, answered: null }, (await h.store.taxIdentities.get(profileId))?.version ?? null, h.now());
  const employee = await addEmployee(h, owner.auth, ownerBase(profileId), { idNumber: KNOWN_ID, firstName: 'Lina', lastName: 'Khoury' });
  return { owner, accountant, profileId, employeeId: employee.id as string };
}

async function invite(h: PayrollHarness, base: string, auth: Record<string, string>, employeeId: string, contact = '052-123-4567') {
  const res = await call(h, 'POST', `${base}/employees/${employeeId}/form-101/invitations`, auth, { taxYear: h.now().getUTCFullYear(), contact });
  expect(res.status).toBe(201);
  return read(res);
}

const lastCode = (sms: MemorySmsTransport) => /(\d{6})/.exec(sms.sent.at(-1)!.text)![1]!;

/** First visit: code, then the passcode: a FULL session. */
async function signUp(h: PayrollHarness, sms: MemorySmsTransport, token: string): Promise<string> {
  expect((await pub(h, 'code', { token })).status).toBe(200);
  const signedIn = await read(await pub(h, 'sign-in', { token, code: lastCode(sms) }));
  expect(signedIn.stage).toBe('SETUP');
  const set = await pub(h, 'passcode', { password: PASSWORD }, signedIn.session);
  expect(set.status).toBe(200);
  return (await read(set)).session as string;
}

const EMPLOYEE_PART = { hasIlId: true, idNumber: KNOWN_ID, lastName: 'Khoury', firstName: 'Lina', birthDate: '1990-04-01', street: 'Herzl', houseNumber: '5', city: 'Haifa', phone: '048123456', mobile: '0521234567', sex: 'F', maritalStatus: 'SINGLE', ilResident: true, kibbutzMember: 'NO' };

async function fill(h: PayrollHarness, session: string) {
  for (const [part, value] of [['B', EMPLOYEE_PART], ['D', { startDate: `${h.now().getUTCFullYear()}-01-01`, salaryType: 'MONTHLY' }], ['E', { has: 'NO' }]] as const) {
    const res = await pub(h, `parts/${part}`, { value }, session, 'PUT');
    expect(res.status, part).toBe(200);
  }
}

async function attachIdCard(h: PayrollHarness, session: string) {
  const started = await pub(h, 'attachments', { kind: 'ID_CARD', filename: 'id.jpg', mimeType: 'image/jpeg', sizeBytes: 1234 }, session);
  expect(started.status).toBe(201);
  const { fileId, upload } = await read(started);
  const url = upload.url as string;
  h.storage.put(url.slice('memory://upload/'.length, url.indexOf('?')), { sizeBytes: 1234, contentType: 'image/jpeg' });
  const done = await pub(h, 'attachments/complete', { kind: 'ID_CARD', fileId }, session);
  expect(done.status).toBe(200);
}

describe('FORM_101 off', () => {
  it('every Form 101 route answers 404, the employer’s and the employee’s', async () => {
    const { h } = harness({ form101: false });
    const { owner, profileId, employeeId } = await employer(h);
    expect((await call(h, 'POST', `${ownerBase(profileId)}/employees/${employeeId}/form-101/invitations`, owner.auth, { taxYear: 2026, contact: '0521234567' })).status).toBe(404);
    for (const path of ['hello', 'code', 'sign-in', 'draft', 'lock']) expect((await pub(h, path, { token: 'x'.repeat(43) })).status, path).toBe(404);
  });
});

describe('the invitation', () => {
  it('owner and accountant invite; one live per employee and year; the token once, its digest kept, the contact sealed; audited', async () => {
    const { h } = harness();
    const { owner, accountant, profileId, employeeId } = await employer(h);
    const first = await invite(h, ownerBase(profileId), owner.auth, employeeId);
    expect(first).toMatchObject({ contactKind: 'MOBILE', contactMasked: '•• ••• 4567', passcodeSet: false });
    const second = await invite(h, clientBase(profileId), accountant.auth, employeeId, 'lina@studio.ps');
    expect((await pub(h, 'hello', { token: first.token })).status).toBe(404);
    expect((await pub(h, 'hello', { token: second.token })).status).toBe(200);
    const live = await h.store.form101.currentInvitation(profileId, employeeId, h.now().getUTCFullYear());
    expect(JSON.stringify(live)).not.toContain('lina@studio.ps');
    expect(JSON.stringify(live)).not.toContain(second.token);
    const current = await read(await call(h, 'GET', `${ownerBase(profileId)}/employees/${employeeId}/form-101/invitations?taxYear=${h.now().getUTCFullYear()}`, owner.auth));
    expect(current.invitation).toMatchObject({ contactKind: 'EMAIL', contactMasked: 'l•••@studio.ps' });
    const audit = (await h.store.audit.listByOrganization(profileId, 50)).filter((e) => e.action === 'payroll.form101.invited');
    expect(audit.map((e) => [e.actorId, (e.metadata as Record<string, unknown>).as])).toEqual(expect.arrayContaining([[owner.userId, 'owner'], [accountant.userId, 'accountant']]));
    expect((await call(h, 'DELETE', `${ownerBase(profileId)}/employees/${employeeId}/form-101/invitations?taxYear=${h.now().getUTCFullYear()}`, owner.auth)).status).toBe(204);
    expect((await pub(h, 'hello', { token: second.token })).status).toBe(404);
  });

  it('refuses a contact that is neither a mobile nor an e-mail, and a far tax year', async () => {
    const { h } = harness();
    const { owner, profileId, employeeId } = await employer(h);
    const base = `${ownerBase(profileId)}/employees/${employeeId}/form-101/invitations`;
    expect((await read(await call(h, 'POST', base, owner.auth, { taxYear: 2026, contact: 'not a contact' }))).error.details.reason).toBe('F101_CONTACT_INVALID');
    expect((await read(await call(h, 'POST', base, owner.auth, { taxYear: 2030, contact: '0521234567' }))).error.details.reason).toBe('F101_TAX_YEAR');
  });
});

describe('signing in', () => {
  it('the link alone shows no form: hello names only the employer, the first name and the masked contact; the form needs a session', async () => {
    const { h } = harness();
    const { owner, profileId, employeeId } = await employer(h);
    const { token } = await invite(h, ownerBase(profileId), owner.auth, employeeId);
    const hello = await read(await pub(h, 'hello', { token }));
    expect(hello).toEqual({ employerName: 'Studio Haddad', firstName: 'Lina', taxYear: h.now().getUTCFullYear(), contactKind: 'MOBILE', contactMasked: '•• ••• 4567', step: 'SEND_CODE', lockedUntil: null });
    expect(JSON.stringify(hello)).not.toContain(KNOWN_ID);
    expect((await pub(h, 'draft', {})).status).toBe(401);
    expect((await pub(h, 'draft', {}, 'forged.session')).status).toBe(401);
  });

  it('first visit: code by SMS (with the WebOTP line), then the passcode; a return visit: passcode, then code', async () => {
    const { h, sms } = harness();
    const { owner, profileId, employeeId } = await employer(h);
    const { token } = await invite(h, ownerBase(profileId), owner.auth, employeeId);
    await signUp(h, sms, token);
    expect(sms.sent[0]).toMatchObject({ to: '+972521234567', senderId: 'MTB3A' });
    expect(sms.sent[0]!.text).toMatch(/^رمز نموذج 101: \d{6}\n\n@[^ ]+ #\d{6}$/);
    expect((await read(await pub(h, 'hello', { token }))).step).toBe('PASSWORD');
    h.setNow(new Date(h.now().getTime() + 60_000));
    const noPassword = await pub(h, 'code', { token });
    expect((await read(noPassword)).error.details.reason).toBe('F101_PASSWORD_WRONG');
    expect((await pub(h, 'code', { token, password: PASSWORD, locale: 'he' })).status).toBe(200);
    expect(sms.sent.at(-1)!.text).toMatch(/^קוד לטופס 101: /);
    const full = await read(await pub(h, 'sign-in', { token, code: lastCode(sms) }));
    expect(full.stage).toBe('FULL');
    expect((await pub(h, 'draft', {}, full.session)).status).toBe(200);
  });

  it('three wrong codes lock for a while (form101_signin_locked); the third lock revokes the invitation', async () => {
    const { h, sms, events } = harness();
    const { owner, profileId, employeeId } = await employer(h);
    const { token } = await invite(h, ownerBase(profileId), owner.auth, employeeId);
    for (let lock = 1; lock <= 3; lock++) {
      expect((await pub(h, 'code', { token })).status).toBe(200);
      const wrong = lastCode(sms) === '000000' ? '111111' : '000000';
      expect((await read(await pub(h, 'sign-in', { token, code: wrong }))).error.details).toMatchObject({ reason: 'F101_CODE_WRONG', triesLeft: 2 });
      await pub(h, 'sign-in', { token, code: wrong });
      const third = await pub(h, 'sign-in', { token, code: wrong });
      if (lock < 3) {
        expect(third.status).toBe(429);
        expect((await read(third)).error.details.reason).toBe('F101_LOCKED');
        expect((await pub(h, 'code', { token })).status).toBe(429);
        h.setNow(new Date(h.now().getTime() + 16 * 60_000));
      } else {
        expect(third.status).toBe(404);
      }
    }
    expect(events.events.filter((e) => e.name === 'form101_signin_locked')).toHaveLength(3);
    expect((await pub(h, 'hello', { token })).status).toBe(404);
  });
});

describe('filling and sending', () => {
  it('draft → parts → document → lock; the declaration verbatim with its hash; two PDFs; later edits refused; no ID in logs, audits or events', async () => {
    const { h, sms, events, lines } = harness();
    const { owner, profileId, employeeId } = await employer(h);
    const { token } = await invite(h, ownerBase(profileId), owner.auth, employeeId);
    const session = await signUp(h, sms, token);
    const draft = await read(await pub(h, 'draft', {}, session));
    expect(draft.version).toMatchObject({ versionNo: 1, status: 'DRAFT', carriedParts: [] });
    expect(draft.data.employer).toEqual({ name: 'Studio Haddad', address: 'Herzl 1, Haifa', phone: '048000000', deductionsFileNumber: '912345678' });
    await fill(h, session);

    const blocked = await pub(h, 'lock', { password: PASSWORD, declarationAccepted: true, locale: 'ar' }, session);
    expect((await read(blocked)).error.details).toMatchObject({ reason: 'F101_INCOMPLETE', attachmentsMissing: ['ID_CARD'] });
    await attachIdCard(h, session);
    const noTick = await read(await pub(h, 'lock', { password: PASSWORD, declarationAccepted: false, locale: 'ar' }, session));
    expect(noTick.error.details.invalid).toContain('declaration.accepted');
    expect((await read(await pub(h, 'lock', { password: 'wrong password!', declarationAccepted: true, locale: 'ar' }, session))).error.details.reason).toBe('F101_PASSWORD_WRONG');

    const locked = await pub(h, 'lock', { password: PASSWORD, declarationAccepted: true, locale: 'ar' }, session);
    expect(locked.status).toBe(200);
    const view = await read(locked);
    expect(view.version).toMatchObject({ status: 'EMPLOYEE_SIGNED', hasEmployeeCopy: true });
    const stored = (await h.store.form101.getVersion(profileId, view.version.id))!.version;
    expect(stored.declarationText).toContain('ל‑Studio Haddad על כל שינוי');
    expect(stored.declarationText).toMatch(/^אני מצהיר\/ה בזאת/);
    expect(stored.declarationHash).toBe(createHash('sha256').update(stored.declarationText!).digest('hex'));
    expect(stored.employeePdfAttachmentId).not.toBeNull();
    expect(stored.toSignPdfAttachmentId).not.toBeNull();
    const copy = await h.store.payroll.getFile(profileId, stored.employeePdfAttachmentId!);
    expect(copy).toMatchObject({ status: 'READY', mimeType: 'application/pdf' });

    expect((await pub(h, 'parts/B', { value: EMPLOYEE_PART }, session, 'PUT')).status).toBe(409);
    expect((await pub(h, 'lock', { password: PASSWORD, declarationAccepted: true, locale: 'ar' }, session)).status).toBe(409);
    const download = await read(await pub(h, 'download', { versionId: view.version.id }, session));
    expect(download.filename).toMatch(/^form-101-\d{4}-v1\.pdf$/);

    expect(events.events.map((e) => e.name)).toEqual(['form101_started', 'form101_sent', 'form101_pdf_downloaded']);
    for (const e of events.events) expect(Object.keys(e.properties).every((k) => ['tax_year', 'carry_over', 'part'].includes(k))).toBe(true);
    const audits = await h.store.audit.listByOrganization(profileId, 200);
    expect(audits.map((e) => e.action)).toEqual(expect.arrayContaining(['payroll.form101.invited', 'payroll.form101.passcode_set', 'payroll.form101.locked']));
    for (const text of [JSON.stringify(audits), JSON.stringify(events.events), lines.join('\n')]) {
      expect(text).not.toContain(KNOWN_ID);
      expect(text).not.toContain('Khoury');
      expect(text).not.toContain('0521234567');
    }
  });

  it('refuses forbidden fields server-side, whatever the page drew', async () => {
    const { h, sms } = harness();
    const { owner, profileId, employeeId } = await employer(h);
    const session = await signUp(h, sms, (await invite(h, ownerBase(profileId), owner.auth, employeeId)).token);
    await pub(h, 'draft', {}, session);
    const res = await pub(h, 'parts/B', { value: { ...EMPLOYEE_PART, passportNumber: 'AB12345', salary: 1 } }, session, 'PUT');
    expect((await read(res)).error.details).toMatchObject({ reason: 'F101_FORBIDDEN_FIELD', fields: expect.arrayContaining(['employee.passportNumber', 'employee.salary']) });
    expect((await pub(h, 'parts/F', { value: { lastName: 'X' } }, session, 'PUT')).status).toBe(422);
  });

  it('carry-over from the last accepted form: parts ב/ו arrive, must be confirmed in order, and an edit takes a confirmation away', async () => {
    const { h, sms, events } = harness();
    const { owner, profileId, employeeId } = await employer(h);
    const year = h.now().getUTCFullYear();
    // Last year's accepted form.
    const old = await read(await call(h, 'POST', `${ownerBase(profileId)}/employees/${employeeId}/form-101/invitations`, owner.auth, { taxYear: year - 1, contact: '0521234567' }));
    const oldSession = await signUp(h, sms, old.token);
    await pub(h, 'draft', {}, oldSession);
    await pub(h, 'parts/B', { value: { ...EMPLOYEE_PART, maritalStatus: 'MARRIED' } }, oldSession, 'PUT');
    await pub(h, 'parts/F', { value: { hasIlId: true, idNumber: '000000018', lastName: 'Khoury', firstName: 'Omar', birthDate: '1989-01-01', incomeNone: true } }, oldSession, 'PUT');
    await pub(h, 'parts/D', { value: { startDate: `${year - 1}-01-01`, salaryType: 'MONTHLY' } }, oldSession, 'PUT');
    await pub(h, 'parts/E', { value: { has: 'NO' } }, oldSession, 'PUT');
    await attachIdCard(h, oldSession);
    const sent = await read(await pub(h, 'lock', { password: PASSWORD, declarationAccepted: true, locale: 'ar' }, oldSession));
    expect(sent.version.status).toBe('EMPLOYEE_SIGNED');
    expect(await h.store.form101.decide(profileId, sent.version.id, { status: 'ACCEPTED', reviewedByUserId: owner.userId, signedPdfAttachmentId: sent.version.id, signedAt: h.now(), signatureMethod: 'UPLOAD', signatureValidationAt: h.now(), at: h.now() })).toMatchObject({ kind: 'ok' });

    // This year's: a new invitation (its own passcode: a new invitation is also how a forgotten one is reset).
    const { token } = await invite(h, ownerBase(profileId), owner.auth, employeeId);
    h.setNow(new Date(h.now().getTime() + 60_000));
    const session = await signUp(h, sms, token);
    const draft = await read(await pub(h, 'draft', {}, session));
    expect(draft.version).toMatchObject({ versionNo: 1, carriedParts: ['B', 'F'], confirmedParts: [] });
    expect(draft.data.employee).toMatchObject({ idNumber: KNOWN_ID, maritalStatus: 'MARRIED' });
    expect(draft.data.spouse).toEqual({ hasIlId: true, idNumber: '000000018', lastName: 'Khoury', firstName: 'Omar', birthDate: '1989-01-01' });
    expect(draft.data.income).toBeUndefined();
    expect(draft.reusableKinds).toEqual(['ID_CARD']);
    expect((await read(await pub(h, 'parts/F/confirm', {}, session))).error.details).toMatchObject({ reason: 'F101_PART_ORDER', parts: ['B'] });
    expect((await read(await pub(h, 'parts/B/confirm', {}, session))).version.confirmedParts).toEqual(['B']);
    const edited = await read(await pub(h, 'parts/B', { value: { ...draft.data.employee, street: 'Allenby' } }, session, 'PUT'));
    expect(edited.version.confirmedParts).toEqual([]);
    await pub(h, 'parts/B/confirm', {}, session);
    expect((await read(await pub(h, 'parts/F/confirm', {}, session))).error.details.reason).toBe('F101_PART_INCOMPLETE');
    await pub(h, 'parts/F', { value: { ...draft.data.spouse, incomeNone: true } }, session, 'PUT');
    expect((await read(await pub(h, 'parts/F/confirm', {}, session))).version.confirmedParts).toEqual(['B', 'F']);
    expect((await read(await pub(h, 'attachments/reuse', { kind: 'ID_CARD' }, session))).attachments).toEqual([{ kind: 'ID_CARD', row: null }]);
    const missing = await read(await pub(h, 'missing', {}, session));
    expect(missing.unconfirmedParts).toEqual([]);
    expect(missing.validation.missing).toEqual(expect.arrayContaining(['income.startDate', 'otherIncome.has', 'declaration.accepted']));
    expect(events.events.filter((e) => e.name === 'form101_part_confirmed').map((e) => e.properties)).toEqual([
      { tax_year: year, carry_over: true, part: 'employee' },
      { tax_year: year, carry_over: true, part: 'employee' },
      { tax_year: year, carry_over: true, part: 'spouse' },
    ]);
    expect(events.events.filter((e) => e.name === 'form101_started').map((e) => e.properties.carry_over)).toEqual([false, true]);
  });
});

/** MUT-1995 (ADR-563): the owners' phones hear a sent form once; ids in `data`, the first name only in the line. */
describe('the form101_sent push', () => {
  function pushed(over: { form101?: boolean } = {}) {
    const sms = new MemorySmsTransport();
    const store = new MemoryLedgerStore();
    const sender = new FakePushSender();
    const push = createPushService({ store, sender, logger: pino({ level: 'silent' }) });
    const h = payrollHarness({ store, push, payroll: { vault: TEST_VAULT, form101: over.form101 ?? true }, form101Sms: { transport: sms, senderId: 'MTB3A' } });
    return { h, sms, sender };
  }

  const phone = async (h: PayrollHarness, who: { auth: Record<string, string> }, token: string) =>
    expect((await h.app.request('/v1/push-devices', json({ platform: 'ios', token }, who.auth))).status).toBeLessThan(300);

  async function sendForm(h: PayrollHarness, sms: MemorySmsTransport, owner: { auth: Record<string, string>; userId: string }, profileId: string, employeeId: string) {
    await phone(h, owner, 'owner-phone');
    const { token } = await invite(h, ownerBase(profileId), owner.auth, employeeId);
    const session = await signUp(h, sms, token);
    await pub(h, 'draft', {}, session);
    await fill(h, session);
    await attachIdCard(h, session);
    const locked = await pub(h, 'lock', { password: PASSWORD, declarationAccepted: true, locale: 'ar' }, session);
    expect(locked.status).toBe(200);
    return (await read(locked)).version.id as string;
  }

  it('sends one push per owner device: kind and ids in data, no name in data, the first name in the line', async () => {
    const { h, sms, sender } = pushed();
    const { owner, profileId, employeeId } = await employer(h);
    const versionId = await sendForm(h, sms, owner, profileId, employeeId);
    expect(sender.deliveries).toHaveLength(1);
    const delivery = sender.deliveries[0]!;
    expect(delivery).toMatchObject({ token: 'owner-phone', data: { kind: 'form101_sent', profileId, employeeId, versionId } });
    expect(delivery.body).toContain('Lina');
    expect(delivery.body).not.toContain('Khoury');
    expect(JSON.stringify(delivery.data)).not.toMatch(/Lina|Khoury/);
    expect(Object.keys(delivery.data).sort()).toEqual(['employeeId', 'kind', 'profileId', 'versionId']);
  });

  it('sends nothing when the owner turned the notices off', async () => {
    const { h, sms, sender } = pushed();
    const { owner, profileId, employeeId } = await employer(h);
    await h.store.users.setMailCategory(owner.userId, 'accountantNotices', true, h.now());
    await sendForm(h, sms, owner, profileId, employeeId);
    expect(sender.deliveries).toHaveLength(0);
  });

  it('also reaches the accountant with an ACTIVE grant on the profile, same ids and line, and not one with a grant elsewhere', async () => {
    const { h, sms, sender } = pushed();
    const { owner, accountant, profileId, employeeId } = await employer(h);
    const elsewhere = await person(h);
    const otherOwner = await person(h);
    await shared(h, otherOwner, await businessOf(h, otherOwner, 'Other Studio'), elsewhere);
    await phone(h, accountant, 'accountant-phone');
    await phone(h, elsewhere, 'elsewhere-phone');
    const versionId = await sendForm(h, sms, owner, profileId, employeeId);
    expect(sender.deliveries.map((d) => d.token).sort()).toEqual(['accountant-phone', 'owner-phone']);
    const delivery = sender.deliveries.find((d) => d.token === 'accountant-phone')!;
    expect(delivery.data).toEqual({ kind: 'form101_sent', profileId, employeeId, versionId });
    expect(delivery.body).toContain('Lina');
  });

  it('honours the accountant\'s own notices switch', async () => {
    const { h, sms, sender } = pushed();
    const { owner, accountant, profileId, employeeId } = await employer(h);
    await phone(h, accountant, 'accountant-phone');
    await h.store.users.setMailCategory(accountant.userId, 'accountantNotices', true, h.now());
    await sendForm(h, sms, owner, profileId, employeeId);
    expect(sender.deliveries.map((d) => d.token)).toEqual(['owner-phone']);
  });

  it('sends nothing to an accountant whose grant ended', async () => {
    const { h, sms, sender } = pushed();
    const { owner, accountant, profileId, employeeId } = await employer(h);
    await phone(h, accountant, 'accountant-phone');
    const grant = await h.store.accountantGrants.findActive(accountant.userId, profileId);
    expect(grant).not.toBeNull();
    const revoked = await call(h, 'DELETE', `/v1/profiles/${profileId}/accountants/${grant!.id}`, owner.auth);
    expect(revoked.status).toBeLessThan(300);
    await sendForm(h, sms, owner, profileId, employeeId);
    expect(sender.deliveries.map((d) => d.token)).toEqual(['owner-phone']);
  });

  it('a co-owner who is also an accountant on the profile hears it once', async () => {
    const { h, sms, sender } = pushed();
    const { owner, profileId, employeeId } = await employer(h);
    // The invite refuses an owner, so the accountant becomes a co-owner after accepting.
    const both = await shared(h, owner, profileId);
    const granted = await h.store.memberships.grantOwner(both.userId, profileId, h.now(), 5, { organizationId: profileId, actorType: 'ADMIN', actorId: 'test', action: 'membership.granted', entityType: 'membership', entityId: null, metadata: { role: 'OWNER' }, requestId: null });
    expect(granted.kind).toBe('granted');
    await phone(h, both, 'both-phone');
    await sendForm(h, sms, owner, profileId, employeeId);
    expect(sender.deliveries.filter((d) => d.token === 'both-phone')).toHaveLength(1);
  });

  it('sends nothing while FORM_101 is off: the door answers 404', async () => {
    const { h, sender } = pushed({ form101: false });
    const res = await pub(h, 'lock', { password: PASSWORD, declarationAccepted: true, locale: 'ar' }, 'x');
    expect(res.status).toBe(404);
    expect(sender.deliveries).toHaveLength(0);
  });
});
