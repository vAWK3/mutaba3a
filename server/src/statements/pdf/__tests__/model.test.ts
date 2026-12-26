import { describe, expect, it } from 'vitest';
import { displayAmount, longDate, monthName, printedAt, shortDate, statementViewModel, withSign } from '../model.js';
import { input, line, page } from './fixtures.js';

const LEVANTINE = ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول'];
const HEBREW = ['ינואר', 'פברואר', 'מרץ', 'אפריל', 'מאי', 'יוני', 'יולי', 'אוגוסט', 'ספטמבר', 'אוקטובר', 'נובמבר', 'דצמבר'];
const ENGLISH = ['January', 'February', 'March', 'April', 'May', 'June', 'July', 'August', 'September', 'October', 'November', 'December'];

describe('dates (AC3: Levantine months in Arabic)', () => {
  it.each(LEVANTINE.map((name, i) => [i + 1, name] as const))('Arabic month %i is %s, never the Egyptian name', (month, name) => {
    const iso = `2026-${String(month).padStart(2, '0')}-15`;
    expect(longDate(iso, 'ar')).toContain(name);
    expect(longDate(iso, 'ar')).not.toMatch(/يناير|فبراير|مارس|أبريل|مايو|يونيو|يوليو|أغسطس|سبتمبر|أكتوبر|نوفمبر|ديسمبر/);
    expect(longDate(iso, 'ar')).toMatch(/15/); // Latin digits
  });

  it.each(HEBREW.map((name, i) => [i + 1, name] as const))('Hebrew month %i is %s', (month, name) => {
    expect(longDate(`2026-${String(month).padStart(2, '0')}-01`, 'he')).toContain(name);
  });

  it.each(ENGLISH.map((name, i) => [i + 1, name] as const))('English month %i is %s', (month, name) => {
    expect(longDate(`2026-${String(month).padStart(2, '0')}-01`, 'en')).toBe(`1 ${name} 2026`);
  });

  it('the retainer month and the short date', () => {
    expect(monthName('2026-10', 'ar')).toContain('تشرين الأول');
    expect(shortDate('2026-11-05')).toBe('05/11/2026');
  });

  it('prints the time in the organization timezone, 24-hour', () => {
    expect(printedAt(new Date('2026-11-30T12:20:00Z'), 'Asia/Jerusalem')).toBe('30/11/2026 14:20');
  });
});

describe('amounts', () => {
  it('groups thousands, keeps the currency decimals, and uses a true minus sign', () => {
    expect(displayAmount(340000n, 'ILS')).toBe('3,400.00');
    expect(displayAmount(-50000n, 'ILS')).toBe('−500.00');
    expect(displayAmount(1234567n, 'JOD')).toBe('1,234.567');
    expect(displayAmount(5n, 'USD')).toBe('0.05');
  });

  it('puts the sign after the number in Hebrew and Arabic, before it in English', () => {
    expect(withSign(450000n, 'ILS', 'he')).toBe('4,500.00 ₪');
    expect(withSign(450000n, 'ILS', 'en')).toBe('₪4,500.00');
  });
});

describe('statementViewModel', () => {
  it('carries the figures of the statement page exactly (AC1)', () => {
    const vm = statementViewModel(input());
    expect(vm.opening).toBe('0.00');
    expect(vm.totals).toEqual({ debit: '9,400.00', credit: '4,900.00', closing: '4,500.00' });
    expect(vm.lines.map((l) => l.balance)).toEqual(['3,400.00', '2,000.00', '8,000.00', '6,000.00', '5,500.00', '4,500.00']);
    expect(vm.closingAmount).toBe('₪4,500.00');
    expect(vm.closingLabel).toBe('Balance owed as of 30 November 2026');
  });

  it('a client in credit reads "in credit" with a positive amount, never a negative "owed" (D15)', () => {
    const over = page([line({ id: 'a', kind: 'PAYMENT', date: '2026-11-01', paymentId: 'p', payment: { id: 'p', method: 'BANK', reference: null } as never, debitMinor: 0n, creditMinor: 20000n, runningMinor: -20000n })]);
    const vm = statementViewModel(input({ page: over }));
    expect(vm.closingLabel).toBe('Client in credit as of 30 November 2026');
    expect(vm.closingAmount).toBe('₪200.00');
  });

  it('names each movement and its document', () => {
    const vm = statementViewModel(input());
    expect(vm.lines.map((l) => l.movement)).toEqual(['Website · phase 1', 'Cash receipts · Bank transfer', 'Phase 2', 'Cash receipts · Bank transfer', 'Phase 1 discount', 'Cash receipts · Bank transfer']);
    expect(vm.lines.map((l) => l.document)).toEqual(['Tax invoice 1031', 'Receipt 2205', 'Tax invoice 1044', 'Receipt 2210', 'Credit note 3', '—']);
    expect(vm.lines[0]).toMatchObject({ date: '02/10/2026', entryNo: 'O-118', due: '01/11/2026', debit: '3,400.00', credit: '' });
  });

  it('the accountant copy carries the payment reference', () => {
    const vm = statementViewModel(input({ layout: 'ACCOUNTANT' }));
    expect(vm.lines[5]!.movement).toBe('Cash receipts · Bank transfer cheque 004512');
    expect(vm.lines[5]!.docType).toBe('—');
  });

  it('prints the issuer details with the dealer line, and the client with its tax ID', () => {
    const vm = statementViewModel(input({ language: 'he' }));
    expect(vm.business).toEqual({ name: 'Nour Design Studio', idLine: 'עוסק מורשה 301234567', address: '12 HaKarmel St, Haifa', contact: ['04-8123456', 'studio@nour.co.il'] });
    expect(vm.client.idLine).toContain('514392817');
    expect(vm.rtl).toBe(true);
  });

  it('without invoicing details, prints the business name as type with nothing else (AC2)', () => {
    const vm = statementViewModel(input({ issuer: null }));
    expect(vm.business).toEqual({ name: 'Nour Studio', idLine: null, address: null, contact: [] });
    expect(vm.logo).toBeNull();
  });

  it('keeps the logo when the business has one (AC2)', () => {
    const vm = statementViewModel(input({ logo: new Uint8Array([0x89, 0x50, 0x4e, 0x47]) }));
    expect(vm.logo).toBeInstanceOf(Buffer);
  });

  it('prints in the business\'s ink', () => {
    expect(statementViewModel(input()).ink).toBe('#111111');
    expect(statementViewModel(input({ issuer: { ...input().issuer!, ink: 'BLUE' } })).ink).toBe('#1B3A8C');
  });

  it('the note prints on the client layout only', () => {
    expect(statementViewModel(input()).note).toBe('Please let us know within 14 days of any remark.');
    expect(statementViewModel(input({ layout: 'ACCOUNTANT' })).note).toBeNull();
    expect(statementViewModel(input({ note: '   ' })).note).toBeNull();
  });

  it('the QR prints on the accountant layout only, and only with a live link', () => {
    const url = 'https://portal.example.test/s/abc';
    expect(statementViewModel(input({ layout: 'ACCOUNTANT', qrUrl: url })).qrUrl).toBe(url);
    expect(statementViewModel(input({ layout: 'ACCOUNTANT', qrUrl: null })).qrUrl).toBeNull();
    expect(statementViewModel(input({ layout: 'CLIENT', qrUrl: url })).qrUrl).toBeNull();
  });

  it('names the period, or all movements when there is none', () => {
    expect(statementViewModel(input({ language: 'ar' })).period).toBe(`${longDate('2026-10-01', 'ar')} – ${longDate('2026-11-30', 'ar')}`);
    const all = statementViewModel(input({ view: { ...input().view, from: null, to: null } }));
    expect(all.period).toBe('All movements · 30 November 2026');
  });
});

describe('a bounced cheque line (MUT-1830)', () => {
  const bounced = line({ id: 'b1', kind: 'PAYMENT_REVERSAL', date: '2026-11-05', debitMinor: 10000n, creditMinor: 0n, runningMinor: 10000n, payment: { id: 'p1', method: 'CASH', reference: null, receiptNumber: null, reversalReasonCode: 'CHEQUE_BOUNCED' } as never });
  const movement = (language: 'en' | 'ar' | 'he', cheque?: { number: string; bankCode: string; bankName: string | null }) =>
    statementViewModel(input({ language, page: page([bounced]), cheques: cheque ? new Map([['b1', { ...cheque, returnedOn: null, returnReason: null, returnReasonNote: null, bankFee: null }]]) : undefined })).lines[0]!.movement;

  it('names the cheque number and its bank in the statement language', () => {
    expect(movement('en', { number: '004811', bankCode: '10', bankName: null })).toBe('Cheque bounced 004811 · Bank Leumi');
    expect(movement('he', { number: '004811', bankCode: '10', bankName: null })).toBe("שיק חוזר 004811 · בנק לאומי");
    expect(movement('ar', { number: '004811', bankCode: '10', bankName: null })).toBe('شيك مرتجع 004811 · بنك لئومي');
  });

  it('a typed bank name wins, and a line with no cheque still says it bounced', () => {
    expect(movement('en', { number: '9', bankCode: '93', bankName: 'Quds Bank' })).toBe('Cheque bounced 9 · Quds Bank');
    expect(movement('en')).toBe('Cheque bounced');
  });
});
