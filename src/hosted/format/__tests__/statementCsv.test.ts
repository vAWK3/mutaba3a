import { describe, expect, it } from 'vitest';
import type { StatementLine } from '../../api/client';
import { buildStatementCsv, statementFileName, type FullStatement, type StatementCsvInput, type StatementCsvLabels } from '../statementCsv';

/** MUT-9: the client statement's CSV. Pure: no fetch, no clock, no i18n runtime, no floats. */

const EN: StatementCsvLabels = {
  title: 'Statement',
  period: 'Period',
  periodAll: 'All movements',
  generated: 'Generated',
  currency: 'Currency',
  cols: { date: 'Date', type: 'Type', number: 'Number', matter: 'Matter', details: 'Details', billed: 'Billed', received: 'Received', balance: 'Balance' },
  opening: 'Opening balance',
  total: 'Total',
  inCredit: 'Client in credit',
  installment: '{position} of {of}',
  kinds: { CHARGE: 'Owed', CREDIT: 'Credit', PAYMENT: 'Payment', PAYMENT_REVERSAL: 'Payment reversed', REFUND: 'Refund' },
  methods: { BANK: 'Bank transfer', CASH: 'Cash' },
};
const AR: StatementCsvLabels = {
  ...EN,
  title: 'كشف حساب',
  period: 'الفترة',
  periodAll: 'كل الحركات',
  generated: 'تاريخ الإصدار',
  currency: 'العملة',
  cols: { date: 'التاريخ', type: 'النوع', number: 'الرقم', matter: 'الملف', details: 'التفاصيل', billed: 'المطلوب', received: 'المستلَم', balance: 'الرصيد' },
  opening: 'الرصيد الافتتاحي',
  total: 'المجموع',
  inCredit: 'الزبون دائن',
};

const base = { debit: '0.00', credit: '0.00', documents: [], due: null, number: null, projectId: null };
const charge = (o: Record<string, unknown>) =>
  ({ ...base, kind: 'CHARGE', receivableId: 'r', origin: { type: 'ADJUSTMENT', title: null }, dueDate: '2026-11-01', net: '0', vat: '0', gross: '0', outstanding: '0', status: 'OPEN', daysOverdue: null, ...o }) as unknown as StatementLine;
const payment = (o: Record<string, unknown>) =>
  ({ ...base, kind: 'PAYMENT', paymentId: 'p', method: 'BANK', reference: null, receiptNumber: null, unallocated: null, allocated: null, ...o }) as unknown as StatementLine;

function statement(currency: string, lines: StatementLine[], o: Partial<FullStatement> = {}): FullStatement {
  return { customerId: 'c', currency, projectId: null, from: '2026-10-01', to: '2026-11-29', asOf: '2026-11-29', openingBalance: '0.00', totals: { debit: '0.00', credit: '0.00' }, closingBalance: '0.00', lines, ...o } as FullStatement;
}

const ILS = statement(
  'ILS',
  [
    charge({ id: 'a', date: '2026-10-03', number: 'CHG-7', debit: '1200.00', runningBalance: '1700.00', projectId: 'm1', origin: { type: 'INSTALLMENT', agreementId: 'g', position: 2, of: 4 } }),
    payment({ id: 'b', date: '2026-10-09', number: 'PAY-12', credit: '500.00', runningBalance: '1200.00', projectId: 'm1', reference: 'ref 88' }),
  ],
  { openingBalance: '500.00', totals: { debit: '1200.00', credit: '500.00' }, closingBalance: '1200.00' },
);

function input(over: Partial<StatementCsvInput> = {}): StatementCsvInput {
  return { client: 'Noor', generatedOn: '2026-11-29', sections: [{ currency: 'ILS', statement: ILS }], labels: EN, matterName: (id) => (id === 'm1' ? 'Logo' : undefined), ...over } as StatementCsvInput;
}

/** A tiny RFC 4180 reader for the tests: BOM off, quotes honoured, CRLF rows. */
function parse(csv: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = '';
  let quoted = false;
  const text = csv.replace(/^\uFEFF/, '');
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i]!;
    if (quoted) {
      if (ch === '"' && text[i + 1] === '"') {
        cell += '"';
        i += 1;
      } else if (ch === '"') quoted = false;
      else cell += ch;
    } else if (ch === '"') quoted = true;
    else if (ch === ',') {
      row.push(cell);
      cell = '';
    } else if (ch === '\r' && text[i + 1] === '\n') {
      if (cell !== '' || row.length > 0) row.push(cell);
      rows.push(row);
      row = [];
      cell = '';
      i += 1;
    } else cell += ch;
  }
  return rows;
}
const minor = (d: string) => BigInt(d.replace('.', ''));

describe('buildStatementCsv layout (MUT-9)', () => {
  it('writes the title, period, date, then one block per currency, with the BOM and CRLF', () => {
    const csv = buildStatementCsv(input());
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    expect(csv.endsWith('\r\n')).toBe(true);
    expect(parse(csv)).toEqual([
      ['Statement', 'Noor'],
      ['Period', '2026-10-01', '2026-11-29'],
      ['Generated', '2026-11-29'],
      [],
      ['Currency', 'ILS'],
      ['Date', 'Type', 'Number', 'Matter', 'Details', 'Billed', 'Received', 'Balance'],
      ['Opening balance', '', '', '', '', '', '', '500.00'],
      ['2026-10-03', 'Owed', 'CHG-7', 'Logo', '2 of 4', '1200.00', '', '1700.00'],
      ['2026-10-09', 'Payment', 'PAY-12', 'Logo', 'Bank transfer ref 88', '', '500.00', '1200.00'],
      ['Total', '', '', '', '', '1200.00', '500.00', '1200.00'],
    ]);
  });

  it('an unbounded range says all movements', () => {
    const csv = buildStatementCsv(input({ sections: [{ currency: 'ILS', statement: { ...ILS, from: null, to: null } }] }));
    expect(parse(csv)[1]).toEqual(['Period', 'All movements']);
  });

  it('totals are the server\'s and reconcile with the rows in the file (BigInt minor units)', () => {
    const rows = parse(buildStatementCsv(input()));
    const lines = rows.filter((r) => /^\d{4}-/.test(r[0]!));
    const opening = minor(rows.find((r) => r[0] === 'Opening balance')![7]!);
    const total = rows.find((r) => r[0] === 'Total')!;
    const billed = lines.reduce((s, r) => s + (r[5] ? minor(r[5]) : 0n), 0n);
    const received = lines.reduce((s, r) => s + (r[6] ? minor(r[6]) : 0n), 0n);
    expect(minor(total[5]!)).toBe(billed);
    expect(minor(total[6]!)).toBe(received);
    expect(opening + billed - received).toBe(minor(total[7]!));
    // the file's balance is the statement's own closing balance, the figure the ledger card shows
    expect(total[7]).toBe(ILS.closingBalance);
  });

  it('copies the server totals as given and never recomputes them', () => {
    const odd = { ...ILS, totals: { debit: '9.00', credit: '8.00' }, closingBalance: '7.00' };
    const total = parse(buildStatementCsv(input({ sections: [{ currency: 'ILS', statement: odd }] }))).find((r) => r[0] === 'Total')!;
    expect(total.slice(5, 8)).toEqual(['9.00', '8.00', '7.00']);
  });
});

describe('buildStatementCsv multi-currency (MUT-9)', () => {
  it('one block per currency, each with its own totals, and no row or total adds two currencies', () => {
    const usd = statement('USD', [charge({ id: 'u', date: '2026-10-05', debit: '300.00', runningBalance: '300.00' })], { openingBalance: '0.00', totals: { debit: '300.00', credit: '0.00' }, closingBalance: '300.00' });
    const rows = parse(buildStatementCsv(input({ sections: [{ currency: 'ILS', statement: ILS }, { currency: 'USD', statement: usd }] })));
    expect(rows.filter((r) => r[0] === 'Currency')).toEqual([
      ['Currency', 'ILS'],
      ['Currency', 'USD'],
    ]);
    const totals = rows.filter((r) => r[0] === 'Total');
    expect(totals.map((r) => r.slice(5, 8))).toEqual([
      ['1200.00', '500.00', '1200.00'],
      ['300.00', '0.00', '300.00'],
    ]);
    expect(rows.flat()).not.toContain('1500.00');
  });
});

describe('buildStatementCsv empty range (MUT-9)', () => {
  it('a range with no lines is a valid file: opening balance, no rows, zero billed and received, balance = opening', () => {
    const empty = statement('ILS', [], { openingBalance: '700.00', totals: { debit: '0.00', credit: '0.00' }, closingBalance: '700.00' });
    const rows = parse(buildStatementCsv(input({ sections: [{ currency: 'ILS', statement: empty }] })));
    expect(rows.slice(4)).toEqual([
      ['Currency', 'ILS'],
      ['Date', 'Type', 'Number', 'Matter', 'Details', 'Billed', 'Received', 'Balance'],
      ['Opening balance', '', '', '', '', '', '', '700.00'],
      ['Total', '', '', '', '', '0.00', '0.00', '700.00'],
    ]);
  });
});

describe('buildStatementCsv escaping and Arabic (MUT-9)', () => {
  it('quotes commas, quotes and newlines; the cell round-trips', () => {
    const tricky = statement('ILS', [charge({ id: 'a', date: '2026-10-03', number: 'CHG-1', debit: '10.00', runningBalance: '10.00', projectId: 'm2', origin: { type: 'ADJUSTMENT', title: 'تعديل "خاص", سطر\nثاني' } })], {
      totals: { debit: '10.00', credit: '0.00' },
      closingBalance: '10.00',
    });
    const csv = buildStatementCsv(input({ client: 'نور, "الأولى"\nمحمد', sections: [{ currency: 'ILS', statement: tricky }], matterName: () => 'شعار, الشركة' }));
    const rows = parse(csv);
    expect(rows[0]).toEqual(['Statement', 'نور, "الأولى"\nمحمد']);
    const row = rows.find((r) => r[0] === '2026-10-03')!;
    expect(row[3]).toBe('شعار, الشركة');
    expect(row[4]).toBe('تعديل "خاص", سطر\nثاني');
  });

  it('text a spreadsheet would run gets the apostrophe guard; amounts, even negative ones, stay raw numbers', () => {
    const line = { ...base, id: 'b', date: '2026-10-04', kind: 'CREDIT', receivableId: 'r', receivableNumber: 'CHG-1', reason: '=HYPERLINK("x")', reasonCode: 'OTHER', credit: '10.00', runningBalance: '-10.00' } as unknown as StatementLine;
    const credit = statement('ILS', [line], { closingBalance: '-10.00', totals: { debit: '0.00', credit: '10.00' } });
    const rows = parse(buildStatementCsv(input({ sections: [{ currency: 'ILS', statement: credit }] })));
    const row = rows.find((r) => r[0] === '2026-10-04')!;
    expect(row[4]).toBe('\'=HYPERLINK("x")');
    expect(row[7]).toBe('-10.00');
  });

  it('a balance below zero keeps the signed number and says the client is in credit on the total row', () => {
    const credit = statement('ILS', [], { openingBalance: '-5.00', closingBalance: '-5.00' });
    const total = parse(buildStatementCsv(input({ sections: [{ currency: 'ILS', statement: credit }] }))).find((r) => r[0] === 'Total')!;
    expect(total[7]).toBe('-5.00');
    expect(total[8]).toBe('Client in credit');
  });

  it('Arabic headers and a leading BOM; the bytes decode back to the same text', () => {
    const csv = buildStatementCsv(input({ client: 'نور', labels: AR }));
    expect(csv.charCodeAt(0)).toBe(0xfeff);
    const bytes = new TextEncoder().encode(csv);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    expect(new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes)).toBe(csv);
    const rows = parse(csv);
    expect(rows[0]).toEqual(['كشف حساب', 'نور']);
    expect(rows[5]).toEqual(['التاريخ', 'النوع', 'الرقم', 'الملف', 'التفاصيل', 'المطلوب', 'المستلَم', 'الرصيد']);
    // data stays machine-readable: ASCII digits, the same column order as English
    expect(rows[7]![0]).toBe('2026-10-03');
    expect(rows.flat().join('')).not.toMatch(/[٠-٩]/);
  });
});

describe('buildStatementCsv details (MUT-9)', () => {
  it('builds Details from the origin, the payment method and reference, and a credit or reversal reason', () => {
    const lines = [
      charge({ id: '1', date: '2026-10-01', origin: { type: 'RETAINER_CHARGE', agreementId: 'g', serviceMonth: '2026-10' } }),
      charge({ id: '2', date: '2026-10-02', origin: { type: 'CONTINGENCY_FEE', agreementId: 'g' } }),
      { ...base, id: '3', date: '2026-10-03', kind: 'CREDIT', receivableId: 'r', receivableNumber: 'CHG-1', reason: 'Discount', reasonCode: 'OTHER', credit: '1.00', runningBalance: '0.00' } as unknown as StatementLine,
      { ...base, id: '4', date: '2026-10-04', kind: 'PAYMENT_REVERSAL', paymentId: 'p', receiptNumber: null, reason: 'Bounced', reasonCode: 'OTHER', debit: '1.00', runningBalance: '1.00' } as unknown as StatementLine,
      { ...base, id: '5', date: '2026-10-05', kind: 'REFUND', refundId: 'f', creditNoteId: 'n', method: 'CASH', reference: null, debit: '1.00', runningBalance: '2.00' } as unknown as StatementLine,
    ];
    const rows = parse(buildStatementCsv(input({ sections: [{ currency: 'ILS', statement: statement('ILS', lines) }] })));
    const byDate = (d: string) => rows.find((r) => r[0] === d)!;
    expect(byDate('2026-10-01').slice(1, 5)).toEqual(['Owed', '', '', '2026-10']);
    expect(byDate('2026-10-02')[4]).toBe('');
    expect(byDate('2026-10-03').slice(1, 5)).toEqual(['Credit', '', '', 'Discount']);
    expect(byDate('2026-10-04').slice(1, 5)).toEqual(['Payment reversed', '', '', 'Bounced']);
    expect(byDate('2026-10-05').slice(1, 5)).toEqual(['Refund', '', '', 'Cash']);
  });
});

describe('statementFileName (MUT-9)', () => {
  it('includes the client name and the date range', () => {
    expect(statementFileName('Noor Co', '2026-10-01', '2026-11-29', '2026-11-29')).toBe('statement-Noor-Co-2026-10-01_2026-11-29.csv');
  });
  it('keeps Arabic letters, strips path and control characters, collapses spaces', () => {
    expect(statementFileName('نور  الدين / "ش.م"\u0007', '2026-10-01', '2026-11-29', '2026-11-29')).toBe('statement-نور-الدين-ش.م-2026-10-01_2026-11-29.csv');
  });
  it('an unbounded range is "all" plus today', () => {
    expect(statementFileName('Noor', null, null, '2026-11-29')).toBe('statement-Noor-all_2026-11-29.csv');
  });
  it('caps the client name at 60 characters and survives an empty name', () => {
    expect(statementFileName('x'.repeat(100), null, null, '2026-11-29')).toBe(`statement-${'x'.repeat(60)}-all_2026-11-29.csv`);
    expect(statementFileName('///', null, null, '2026-11-29')).toBe('statement-client-all_2026-11-29.csv');
  });
});

describe('the file byte for byte (MUT-946)', () => {
  it('Arabic labels, a negative amount and cells starting with =', () => {
    const lines = [charge({ id: 'a', date: '2026-10-03', number: 'CHG-7', debit: '100.00', runningBalance: '-100.00', origin: { type: 'ADJUSTMENT', title: '=1+1, "x"' } })];
    const owed = statement('ILS', lines, { openingBalance: '-200.00', totals: { debit: '100.00', credit: '0.00' }, closingBalance: '-100.00' });
    expect(buildStatementCsv(input({ client: '=Noor', labels: AR, sections: [{ currency: 'ILS', statement: owed }] }))).toBe(
      '\uFEFF' +
        [
          "كشف حساب,'=Noor",
          'الفترة,2026-10-01,2026-11-29',
          'تاريخ الإصدار,2026-11-29',
          '',
          'العملة,ILS',
          'التاريخ,النوع,الرقم,الملف,التفاصيل,المطلوب,المستلَم,الرصيد',
          'الرصيد الافتتاحي,,,,,,,-200.00',
          '2026-10-03,Owed,CHG-7,,"\'=1+1, ""x""",100.00,,-100.00',
          'المجموع,,,,,100.00,0.00,-100.00,الزبون دائن',
          '',
        ].join('\r\n'),
    );
  });
});
