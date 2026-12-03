import { describe, expect, it } from 'vitest';
import { buildUniformFile, type UniformFileBooks, type UniformFileInput } from '../export.js';
import { CUSTOMER, CUSTOMER_KEY, doc, expense, line, shekels } from './books-fixtures.js';

/** MUT-1156 (ADR-397): the bookkeeping module in the file: A000 1013/1014, B100, B110 balances, the trial balance. */

const input = (over: Partial<UniformFileInput> = {}): UniformFileInput => ({
  issuer: { vatId: '515151515', legalName: 'סטודיו לדוגמה בע״מ', address: 'יפו 1', city: 'ירושלים', dealerType: 'COMPANY' },
  documents: [],
  originals: new Map(),
  range: { from: '2026-03-01', to: '2026-12-31' },
  producedAt: new Date('2026-11-22T16:30:00Z'),
  primaryId: '123456789012345',
  software: { registrationNumber: '00000000', name: 'MTB3A', version: '1.0.0', houseVatId: '517108775', houseName: 'נאראבנד סטודיו בע"מ' },
  ...over,
});
const books = (over: Partial<UniformFileBooks> = {}): UniformFileBooks => ({ expenses: [], categories: new Map(), historyDocuments: [], historyExpenses: [], settled: new Set(), refunds: new Map(), ...over });

const lines = (buf: Uint8Array) => Buffer.from(buf).toString('latin1').split('\r\n').filter((l) => l.length > 0);
const field = (record: string, start: number, width: number) => record.slice(start - 1, start - 1 + width);
const code = (record: string) => record.slice(0, 4);
const signed = (s: string) => BigInt(s);
const records = (file: { bkmv: Uint8Array }, type: string) => lines(file.bkmv).filter((l) => code(l) === type);

describe('the bookkeeping module in the uniform file', () => {
  const invoiceReceipt = doc('TAX_INVOICE_RECEIPT', 8, { documentDate: '2026-04-01' });
  const credit = doc('CREDIT_NOTE', 1, { documentDate: '2026-05-01', originalId: invoiceReceipt.id, lines: [line('זיכוי', 50)] });
  const originals = new Map([[invoiceReceipt.id, { docType: 'TAX_INVOICE_RECEIPT' as const, number: 8 }]]);
  const file = buildUniformFile(input({ documents: [invoiceReceipt, credit], originals, books: books({ expenses: [expense('e1', { occurredOn: '2026-04-02' })] }) }));

  it('A000 declares double-entry books balanced per transaction; the INI counts B100 first', () => {
    const [a000, ...summary] = lines(file.ini);
    expect(field(a000!, 185, 1)).toBe('2');
    expect(field(a000!, 186, 1)).toBe('1');
    expect(summary.map(code)).toEqual(['B100', 'B110', 'C100', 'D110', 'D120', 'M100']);
    expect(Number(field(summary[0]!, 5, 15))).toBe(records(file, 'B100').length);
    expect(records(file, 'B100').length).toBe(9);
  });

  it('writes B100 at 317 characters, numbered like every record, with the debit or credit sign and positive amounts', () => {
    const b100 = records(file, 'B100');
    for (const l of b100) {
      expect(l.length).toBe(317);
      expect(['1', '2']).toContain(field(l, 203, 1));
      expect(signed(field(l, 207, 15))).toBeGreaterThan(0n);
    }
    const all = lines(file.bkmv);
    all.forEach((l, i) => expect(Number(field(l, 5, 9))).toBe(i + 1));
    expect(field(b100[0]!, 14, 9)).toBe('515151515');
  });

  it('the first transaction is the invoice-receipt: lines 1..3 of transaction 1 on its date, referring to its C100', () => {
    const [first, second, third] = records(file, 'B100');
    expect([field(first!, 23, 10), field(first!, 33, 5)]).toEqual(['0000000001', '00001']);
    expect([field(second!, 23, 10), field(second!, 33, 5)]).toEqual(['0000000001', '00002']);
    expect(field(third!, 33, 5)).toBe('00003');
    expect([field(first!, 61, 20).trim(), field(first!, 81, 3)]).toEqual(['8', '320']);
    expect([field(first!, 157, 8), field(first!, 165, 8)]).toEqual(['20260401', '20260401']);
    expect(field(first!, 173, 15).trim()).toBe('BANK');
    expect(field(first!, 203, 1)).toBe('1');
    expect(field(second!, 203, 1)).toBe('2');
    expect(field(second!, 173, 15).trim()).toBe('INC1800');
    expect(field(first!, 188, 15).trim()).toBe('');
  });

  it('the credit note names its tax invoice in 1359/1360', () => {
    const creditLine = records(file, 'B100').find((l) => field(l, 81, 3) === '330')!;
    expect([field(creditLine, 84, 20).trim(), field(creditLine, 104, 3)]).toEqual(['8', '320']);
  });

  it('every reference points at a C100 of the file (documents) and every account at a B110', () => {
    const c100 = new Set(records(file, 'C100').map((l) => `${field(l, 26, 20).trim()}/${field(l, 23, 3)}`));
    const keys = new Set(records(file, 'B110').map((l) => field(l, 23, 15).trim()));
    for (const l of records(file, 'B100')) {
      if (field(l, 81, 3) !== '000') expect(c100.has(`${field(l, 61, 20).trim()}/${field(l, 81, 3)}`)).toBe(true);
      expect(keys.has(field(l, 173, 15).trim()), field(l, 173, 15)).toBe(true);
    }
  });

  it('the books balance: B110 totals debit = credit, and the trial balance says so', () => {
    const b110 = records(file, 'B110');
    const debit = b110.reduce((s, l) => s + signed(field(l, 293, 15)), 0n);
    const credit = b110.reduce((s, l) => s + signed(field(l, 308, 15)), 0n);
    expect(debit).toBe(credit);
    const b100 = records(file, 'B100');
    const side = (s: string) => b100.filter((l) => field(l, 203, 1) === s).reduce((sum, l) => sum + signed(field(l, 207, 15)), 0n);
    expect(side('1')).toBe(side('2'));
    expect(side('1')).toBe(debit);
    expect(file.trialBalance).toMatchObject({ debit, credit, transactions: 3, foreignExpenses: 0 });
    const closing = file.trialBalance!.rows.reduce((s, r) => s + r.closing, 0n);
    expect(closing).toBe(0n);
  });

  it('B110 carries the account group, and a customer account its tax number', () => {
    const accounts = Object.fromEntries(records(file, 'B110').map((l) => [field(l, 23, 15).trim(), l]));
    expect(Object.keys(accounts).sort()).toEqual([CUSTOMER_KEY, 'BANK', 'EXPNOCAT', 'EXPPAY', 'INC1800', 'VATIN', 'VATOUT'].sort());
    expect(field(accounts.BANK!, 88, 15).trim()).toBe('110');
    expect(field(accounts.INC1800!, 88, 15).trim()).toBe('400');
    expect(field(accounts.VATOUT!, 88, 15).trim()).toBe('200');
    expect(field(accounts.VATIN!, 88, 15).trim()).toBe('210');
    expect(field(accounts.EXPPAY!, 88, 15).trim()).toBe('120');
    expect(field(accounts.EXPNOCAT!, 88, 15).trim()).toBe('500');
    expect(field(accounts[CUSTOMER_KEY]!, 88, 15).trim()).toBe('100');
    expect(field(accounts[CUSTOMER_KEY]!, 327, 9)).toBe('514713288');
    expect(field(accounts.BANK!, 327, 9)).toBe('000000000');
  });

  it('without books the file holds the documents only: 1013 = 0, no B100, customer accounts at zero', () => {
    const plain = buildUniformFile(input({ documents: [invoiceReceipt, credit], originals }));
    const a000 = lines(plain.ini)[0]!;
    expect([field(a000, 185, 1), field(a000, 186, 1)]).toEqual(['0', '0']);
    expect(records(plain, 'B100')).toEqual([]);
    expect(lines(plain.ini).map(code)).not.toContain('B100');
    const [b110] = records(plain, 'B110');
    expect([field(b110!, 88, 15).trim(), field(b110!, 278, 15), field(b110!, 293, 15)]).toEqual(['100', '+00000000000000', '+00000000000000']);
    expect(plain.trialBalance).toBeUndefined();
  });
});

describe('opening balances', () => {
  const lastYear = doc('TAX_INVOICE_RECEIPT', 1, { documentDate: '2025-11-01' });
  const sameYear = doc('TAX_INVOICE_RECEIPT', 2, { documentDate: '2026-01-15' });
  const owed = doc('RECEIPT', 1, { documentDate: '2026-02-01', method: 'CASH' });
  const inRange = doc('TAX_INVOICE_RECEIPT', 3, { documentDate: '2026-03-05' });
  const history = buildUniformFile(
    input({
      documents: [inRange],
      books: books({ historyDocuments: [lastYear, sameYear, owed], historyExpenses: [expense('h1', { occurredOn: '2025-12-01' }), expense('h2', { occurredOn: '2026-02-10' })] }),
    }),
  );
  const account = (key: string) => records(history, 'B110').find((l) => field(l, 23, 15).trim() === key)!;
  const opening = (key: string) => signed(field(account(key), 278, 15));

  it('money and VAT accounts open with everything before the range', () => {
    expect(opening('BANK')).toBe(2n * 118_000n);
    expect(opening('CASH')).toBe(100_000n);
    expect(opening('VATOUT')).toBe(-(2n * 18_000n));
    expect(opening('EXPPAY')).toBe(-(2n * 11_800n));
  });

  it('income and expense accounts open from 1 January; earlier years sit in retained earnings', () => {
    expect(opening('INC1800')).toBe(-100_000n);
    expect(opening('EXPNOCAT')).toBe(10_000n);
    // 2025: income 1,000 credit less the expense 100 debit (net) = 900 credit.
    expect(opening('RETAINED')).toBe(-100_000n + 10_000n);
  });

  it('the opening balances add up to nothing, and the closing ones too', () => {
    const b110 = records(history, 'B110');
    expect(b110.reduce((s, l) => s + signed(field(l, 278, 15)), 0n)).toBe(0n);
    expect(history.trialBalance!.rows.reduce((s, r) => s + r.closing, 0n)).toBe(0n);
  });

  it('a customer who only appears in the history opens in the file when they hold a balance', () => {
    const credit = doc('RECEIPT', 7, { documentDate: '2026-02-02', customerId: CUSTOMER });
    const out = buildUniformFile(input({ documents: [], books: books({ historyDocuments: [credit] }) }));
    const row = records(out, 'B110').find((l) => field(l, 23, 15).trim() === CUSTOMER_KEY)!;
    expect(signed(field(row, 278, 15))).toBe(-shekels(1000));
  });
});
