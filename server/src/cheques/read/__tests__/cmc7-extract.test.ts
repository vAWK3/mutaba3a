import { describe, expect, it } from 'vitest';
import type { OcrLine } from '../../../receipts/extract/types.js';
import { parseCmc7 } from '../cmc7.js';
import { extractCheque, isCheque, missingRequired } from '../extract.js';

const line = (text: string, y: number, conf = 0.95): OcrLine => ({ text, conf, box: [0, y, 400, y + 20] });

describe('CMC-7 line', () => {
  it('reads number, bank, branch and account from four groups', () => {
    const r = parseCmc7('⑈00001234⑈ 12 ⑆ 345 ⑆ 123456789⑈ 01');
    expect(r).toMatchObject({ number: '00001234', bankCode: '12', branch: '345', account: '123456789' });
    expect(r?.confidence.bankCode).toBeGreaterThan(0.9);
  });
  it('reads symbols OCR printed as other characters, and bank+branch as one group', () => {
    const r = parseCmc7('<00001234> 10790 : 12345678 =');
    expect(r).toMatchObject({ number: '00001234', bankCode: '10', branch: '790', account: '12345678' });
  });
  it('trusts an unlisted bank less', () => {
    const r = parseCmc7('⑈00001234⑈ 99 ⑆ 345 ⑆ 123456789⑈');
    expect(r?.bankCode).toBe('99');
    expect(r?.confidence.bankCode).toBeLessThanOrEqual(0.7);
  });
  it('maps look-alike letters on a digit line', () => {
    expect(parseCmc7('⑈0000I234⑈ 12 ⑆ 345 ⑆ 1234567O9⑈')).toMatchObject({ number: '00001234', account: '123456709' });
  });
  it('leaves a field out when its digits are missing', () => {
    const r = parseCmc7('⑈00001234⑈ 1 ⑆ 345 ⑆ 123456789⑈');
    expect(r?.bankCode).toBeUndefined();
    expect(r?.branch).toBe('345');
  });
  it('is no MICR line for words, a short line or noise', () => {
    expect(parseCmc7('לפקודת ישראל ישראלי')).toBeNull();
    expect(parseCmc7('12 345')).toBeNull();
    expect(parseCmc7('1234 abcdef ghij klmn')).toBeNull();
  });
});

const CHEQUE: OcrLine[] = [
  line('שיק', 5),
  line('דוד לוי בע"מ', 30),
  line('תאריך 15/01/2027', 60),
  line('לפקודת סמיר חדאד', 90),
  line('₪ 1,250.00', 120),
  line('⑈00001234⑈ 12 ⑆ 345 ⑆ 123456789⑈ 01', 300),
];

describe('extractCheque', () => {
  it('reads every field from a Hebrew cheque, a post-dated one included', () => {
    const f = extractCheque({ lines: CHEQUE });
    expect(f.number?.value).toBe('00001234');
    expect(f.bankCode?.value).toBe('12');
    expect(f.branch?.value).toBe('345');
    expect(f.account?.value).toBe('123456789');
    expect(f.amountMinor?.value).toBe('125000');
    expect(f.currency?.value).toBe('ILS');
    expect(f.date?.value).toBe('2027-01-15');
    expect(f.payeeName?.value).toBe('סמיר חדאד');
    expect(f.drawerName?.value).toBe('דוד לוי בע"מ');
    expect(missingRequired(f)).toEqual([]);
  });
  it('reads an English layout with dd.mm.yyyy', () => {
    const f = extractCheque({
      lines: [line('Date 03.02.2027', 20), line('Pay to the order of Acme Ltd', 50), line('NIS *2500.50*', 80), line('⑈00004321⑈ 20 ⑆ 111 ⑆ 87654321⑈', 300)],
    });
    expect(f.date?.value).toBe('2027-02-03');
    expect(f.payeeName?.value).toBe('Acme Ltd');
    expect(f.amountMinor?.value).toBe('250050');
  });
  it('reads an Arabic payee line', () => {
    const f = extractCheque({ lines: [line('ادفعوا لأمر محمد علي', 50), line('⑈00004321⑈ 20 ⑆ 111 ⑆ 87654321⑈', 300)] });
    expect(f.payeeName?.value).toBe('محمد علي');
  });
  it('reports what OCR missed, for the AI fallback', () => {
    const f = extractCheque({ lines: [line('לפקודת סמיר חדאד', 50)] });
    expect(missingRequired(f).sort()).toEqual(['account', 'amountMinor', 'bankCode', 'branch', 'date', 'number']);
  });
  it('leaves a low-confidence field out', () => {
    const f = extractCheque({ lines: [line('⑈00001234⑈ 12 ⑆ 345 ⑆ 123456789⑈', 300, 0.3)] });
    expect(f.number).toBeUndefined();
  });
  it('reads a bare date digit as no amount', () => {
    const f = extractCheque({ lines: [line('15/01/2027', 20), line('⑈00001234⑈ 12 ⑆ 345 ⑆ 123456789⑈', 300)] });
    expect(f.amountMinor).toBeUndefined();
  });
});

describe('isCheque', () => {
  it('needs a MICR line with a bank and an account, and a cheque cue', () => {
    expect(isCheque(CHEQUE)).toBe(true);
    expect(isCheque(CHEQUE.slice(0, 5))).toBe(false);
    expect(isCheque([line('חשבונית מס 1234', 10), line('סה"כ 100.00', 40)])).toBe(false);
  });
  it('accepts a layout cue without the title: a date and an amount', () => {
    expect(isCheque([line('15/01/2027', 20), line('₪ 900.00', 50), line('⑈00001234⑈ 12 ⑆ 345 ⑆ 123456789⑈', 300)])).toBe(true);
  });
});
