import { describe, expect, it } from 'vitest';
import { readReceipt } from '../extract.js';

/** MUT-1576: a bank transfer confirmation is read as who was paid, how much and when. Every sample is invented. */

const read = (lines: string[], ownNames: string[] = ['Nour Studio']) => readReceipt({ pdfText: lines.join('\n') }, { readerVersion: 'test', receivedOn: '2026-12-10', ownNames });
const of = (lines: string[], ownNames?: string[]) => {
  const s = read(lines, ownNames).suggestion;
  return { payee: s.vendorName?.value, total: s.totalMinor?.value, currency: s.currency?.value, date: s.date?.value, paidWith: s.paidWith?.value, transfer: s.transfer };
};

const HE = ['בנק הדוגמה', 'אישור ביצוע העברה', 'שם המוטב: רים חדאד', 'חשבון המוטב: 12-345-678901', 'סכום ההעברה: 4,250.00 ₪', 'עמלה: 6.50 ₪', 'יתרה: 18,200.10 ₪', 'תאריך ערך: 05/12/2026', 'אסמכתא: 99887766'];
const AR = ['بنك المثال', 'إشعار تحويل', 'اسم المستفيد: ريم حداد', 'رقم حساب المستفيد: 345678901', 'مبلغ التحويل: 4,250.00 شيكل', 'العمولة: 6.50 شيكل', 'تاريخ التنفيذ: 05/12/2026'];
const EN = ['Example Bank', 'Transfer confirmation', 'Beneficiary name: Reem Haddad', 'Beneficiary account: 345678901', 'Transfer amount: ILS 4,250.00', 'Fee: ILS 6.50', 'Available balance: ILS 18,200.10', 'Value date: 05/12/2026', 'Reference: TR-99887766'];
const READ = { total: '425000', currency: 'ILS', date: '2026-12-05', paidWith: 'BANK', transfer: true };

describe('a bank transfer confirmation (MUT-1576)', () => {
  it.each([
    ['Hebrew', HE, 'רים חדאד'],
    ['Arabic', AR, 'ريم حداد'],
    ['English', EN, 'Reem Haddad'],
  ])('%s: payee, amount without the fee, and date; never the bank', (_language, lines, payee) => {
    expect(of(lines)).toEqual({ ...READ, payee });
  });

  it('reads a value printed on the line under its label', () => {
    expect(of(['Example Bank', 'Payment confirmation', 'Payee', 'Reem Haddad', 'Amount', '4,250.00 ILS', 'Execution date: 05/12/2026'])).toEqual({ ...READ, payee: 'Reem Haddad' });
  });

  it('keeps no account number, document number, kind or VAT, and remembers no identifiers', () => {
    const { suggestion, buyerIdentifiers, vendorIdentifiers } = read(HE);
    expect(JSON.stringify(suggestion)).not.toMatch(/678901|99887766/);
    expect([suggestion.documentNumber, suggestion.documentKind, suggestion.vatMinor, suggestion.registrationNo]).toEqual([undefined, undefined, undefined, undefined]);
    expect([buyerIdentifiers, vendorIdentifiers]).toEqual([[], []]);
  });

  it('leaves the amount empty when two differ', () => {
    expect(of(['Transfer confirmation', 'Payee: Reem Haddad', 'Amount: 100.00 ILS', 'Amount: 250.00 ILS', 'Value date: 05/12/2026']).total).toBeUndefined();
  });

  it.each([
    ['rejected', [...EN, 'Status: rejected']],
    ['cancelled in Hebrew', [...HE, 'ההעברה בוטלה']],
    ['future-dated', EN.map((line) => line.replace('05/12/2026', '25/12/2026'))],
    ['money received by this profile', EN.map((line) => line.replace('Reem Haddad', 'Nour Studio'))],
  ])('%s: nothing is suggested as spending', (_case, lines) => {
    expect(of(lines)).toMatchObject({ payee: undefined, total: undefined, paidWith: undefined });
  });

  it.each([
    ['a tax invoice with bank details in its footer', ['Studio Supplies Ltd', 'Tax invoice 1043', 'Total: 117.00 ILS', 'Pay by bank transfer', 'Beneficiary: Studio Supplies Ltd', 'Transfer confirmation to be sent by email']],
    ['a receipt paid by transfer', ['חנות הדוגמה', 'קבלה 2044', 'העברה בנקאית', 'סכום: 117.00 ₪']],
    ['a bank letter', ['Example Bank', 'Account confirmation', 'Beneficiary: Reem Haddad']],
    ['a card slip', ['Example Shop', 'אישור עסקה', 'סכום עסקה 117.00', '**** 4821']],
  ])('%s is not a transfer', (_case, lines) => {
    expect(read(lines).suggestion.transfer).toBeUndefined();
  });
});
