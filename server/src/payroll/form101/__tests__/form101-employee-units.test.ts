import { PDFDocument, PDFName } from 'pdf-lib';
import { describe, expect, it } from 'vitest';
import { declarationHash, declarationText, EMPLOYEE_COPY_LINE_HE } from '../declaration.js';
import { invitationUsable, maskContact, parseContact } from '../invitations.js';
import { EMPLOYER_SIGNATURE_FIELD, form101Definition, productionStamp, renderForm101Pdf, type Form101PdfInput } from '../pdf.js';
import type { Form101InvitationRecord } from '../repository.js';
import { readSession, signSession } from '../session.js';

/** MUT-1902: the pure pieces of the employee's door: contacts, the session, the declaration and the two PDFs. */
const PEPPER = 'session-pepper-with-at-least-32-chars!!';
const T0 = new Date('2026-12-13T12:32:00Z');

describe('contacts', () => {
  it('reads an Israeli mobile, an E.164 number or an e-mail from one field; masks it', () => {
    expect(parseContact('052-123 4567')).toEqual({ kind: 'MOBILE', value: '+972521234567' });
    expect(parseContact('+447700900123')).toEqual({ kind: 'MOBILE', value: '+447700900123' });
    expect(parseContact(' Lina@Studio.PS ')).toEqual({ kind: 'EMAIL', value: 'lina@studio.ps' });
    for (const bad of ['12345', 'lina@', '03-1234567x', '']) expect(parseContact(bad)).toBeNull();
    expect(maskContact({ kind: 'MOBILE', value: '+972521234567' })).toBe('•• ••• 4567');
    expect(maskContact({ kind: 'EMAIL', value: 'lina@studio.ps' })).toBe('l•••@studio.ps');
  });
});

describe('the invitation’s life', () => {
  const inv = (over: Partial<Form101InvitationRecord> = {}): Form101InvitationRecord => ({ id: 'i', organizationId: 'o', employeeId: 'e', taxYear: 2027, tokenDigest: 'd', contactKind: 'MOBILE', contactSealed: 's', locale: 'ar', expiresAt: new Date(T0.getTime() + 1000), revokedAt: null, createdByUserId: null, createdAt: T0, passcodeHash: null, passcodeSetAt: null, failedAttempts: 0, lockedUntil: null, codeDigest: null, codeExpiresAt: null, codeAttempts: 0, lastSignInAt: null, usesCount: 0, ...over });
  const employee = { id: 'e', endOn: null } as never;
  it('14 days to the first sign-in, then until revoked or the employee’s end day', () => {
    const later = new Date(T0.getTime() + 2000);
    expect(invitationUsable(inv(), employee, T0)).toBe(true);
    expect(invitationUsable(inv(), employee, later)).toBe(false);
    expect(invitationUsable(inv({ passcodeSetAt: T0 }), employee, later)).toBe(true);
    expect(invitationUsable(inv({ passcodeSetAt: T0, revokedAt: T0 }), employee, later)).toBe(false);
    expect(invitationUsable(inv({ passcodeSetAt: T0 }), { id: 'e', endOn: '2026-12-01' } as never, later)).toBe(false);
    expect(invitationUsable(inv(), null, T0)).toBe(false);
  });
});

describe('the employee’s session', () => {
  it('signed, scoped to its stage and the passcode, and idle-expiring', () => {
    const token = signSession(PEPPER, { invitationId: 'i', stage: 'FULL', passcodeAt: 5 }, T0);
    expect(readSession(PEPPER, token, T0)).toMatchObject({ invitationId: 'i', stage: 'FULL', passcodeAt: 5 });
    expect(readSession(PEPPER, token, new Date(T0.getTime() + 31 * 60_000))).toBeNull();
    expect(readSession('another-pepper-with-at-least-32-chars', token, T0)).toBeNull();
    const [body, tag] = token.split('.');
    const forged = Buffer.from(JSON.stringify({ invitationId: 'j', stage: 'FULL', passcodeAt: 5, expiresAt: T0.getTime() + 1e6 })).toString('base64url');
    expect(readSession(PEPPER, `${forged}.${tag}`, T0)).toBeNull();
    expect(readSession(PEPPER, `${body}.${tag}.x`, T0)).toBeNull();
    expect(readSession(PEPPER, undefined, T0)).toBeNull();
  });
});

describe('the declaration', () => {
  it('is the Tax Authority’s text with the employer’s name, hashed as stored', () => {
    const text = declarationText(' Studio Haddad ');
    expect(text).toMatch(/^אני מצהיר\/ה בזאת כי הפרטים שמסרתי בטופס זה הינם מלאים ונכונים\./);
    expect(text).toContain('ל‑Studio Haddad על כל שינוי');
    expect(text).not.toContain('{employer}');
    expect(declarationHash(text)).toMatch(/^[0-9a-f]{64}$/);
    expect(declarationHash(text)).not.toBe(declarationHash(declarationText('Other')));
  });
});

describe('the two PDFs', () => {
  const input = (variant: Form101PdfInput['variant']): Form101PdfInput => ({
    data: { employer: { name: 'Studio Haddad' }, employee: { hasIlId: true, idNumber: '123456782', firstName: 'Lina', lastName: 'Khoury', birthDate: '1990-04-01', maritalStatus: 'SINGLE' }, income: { startDate: '2027-01-01', salaryType: 'MONTHLY' } },
    taxYear: 2027,
    versionNo: 1,
    employerName: 'Studio Haddad',
    declarationText: declarationText('Studio Haddad'),
    producedAt: T0,
    attachments: [{ kind: 'ID_CARD', row: null }],
    variant,
  });
  it('the copy carries the production date and the rule’s line; the to-sign file neither the line nor anything but an empty signature field', async () => {
    expect(productionStamp(T0)).toBe('13/12/2026 14:32');
    const copy = JSON.stringify(form101Definition(input('EMPLOYEE_COPY')));
    const toSignDef = JSON.stringify(form101Definition(input('TO_SIGN')));
    expect(copy).toContain('תאריך הפקה: 13/12/2026 14:32');
    for (const word of EMPLOYEE_COPY_LINE_HE.split(' ')) expect(copy).toContain(word);
    expect(toSignDef).not.toContain('בחתימה אלקטרונית של המעסיק');
    const toSign = await PDFDocument.load(await renderForm101Pdf(input('TO_SIGN')));
    const fields = toSign.getForm().getFields();
    expect(fields.map((f) => f.getName())).toEqual([EMPLOYER_SIGNATURE_FIELD]);
    expect(fields[0]!.acroField.dict.get(PDFName.of('FT'))?.toString()).toBe('/Sig');
    expect(fields[0]!.acroField.dict.get(PDFName.of('V'))).toBeUndefined();
    const plain = await PDFDocument.load(await renderForm101Pdf(input('EMPLOYEE_COPY')));
    expect(plain.getForm().getFields()).toEqual([]);
    expect(plain.getPageCount()).toBe(2);
  });
});
