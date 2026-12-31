import { describe, expect, it } from 'vitest';
import { readStatement, rowKeyOf } from '../read.js';
import { dateOrderOf, datesIn, moneyIn, resolveDate } from '../tokens.js';
import { Sheet, arabicBankStatement, cardStatement, cardWithBadRows, englishBankText, windowOf, yearlessCardText } from './fixtures.js';

/** MUT-791: a statement read into its transactions (AC1), the rows it can't read returned with a reason (AC2). */
describe('reading a card statement (MUT-791 AC1)', () => {
  const reading = readStatement([cardStatement()]);
  const rows = reading.transactions;

  it('knows the statement: a card, its last four digits, its date and its currency', () => {
    expect(reading).toMatchObject({ kind: 'card', accountTail: '1234', statementDate: '2026-11-02', currency: 'ILS' });
  });

  it('reads every purchase across both pages, in order, and nothing else', () => {
    expect(rows.map((r) => [r.page, r.date, r.amountMinor])).toEqual([
      [1, '2026-10-05', '-3980'],
      [1, '2026-10-07', '-4590'],
      [1, '2026-10-01', '-8420'],
      [1, '2026-07-29', '-20000'],
      [1, '2026-10-15', '6000'],
      [2, '2026-10-20', '-25000'],
    ]);
    expect(reading.unreadable).toEqual([]);
  });

  it('keeps a foreign purchase’s own currency beside the shekels charged (ADR-004)', () => {
    expect(rows[0]).toMatchObject({ currency: 'ILS', original: { amountMinor: '1200', currency: 'USD' } });
    // Charged in shekels at the price it was bought for: nothing to add.
    expect(rows[1]!.original).toBeNull();
  });

  it('joins a merchant’s second line to its name and leaves the fee note out', () => {
    expect(rows[0]!.description).toBe('CLOUD HOSTING CO AMSTERDAM');
    expect(rows[1]!.description).toBe('STREAM MEDIA');
  });

  it('reads the category and an instalment purchase’s payment and full price', () => {
    expect(rows[2]).toMatchObject({ description: 'מאפיית הכרמל', category: 'מזון', installment: null });
    expect(rows[3]).toMatchObject({ installment: { number: 4, of: 6 }, original: { amountMinor: '120000', currency: 'ILS' } });
  });

  it('reads a refund printed with a minus as money in', () => {
    expect(rows[4]).toMatchObject({ description: 'זיכוי חנות ספורט', amountMinor: '6000' });
  });

  it('checks each section against the total it prints, across a page break', () => {
    expect(reading.checks).toEqual([
      { page: 1, printedMinor: '8570', readMinor: '8570', matches: true },
      { page: 2, printedMinor: '47420', readMinor: '47420', matches: true },
    ]);
  });

  it('reports a section whose rows don’t add up to its total', () => {
    const window = cardStatement();
    // Drop the fuel purchase: the domestic total no longer matches.
    const fuel = window.lines.filter((l) => l.page === 2 && l.box[1] === 52);
    const missing = readStatement([{ ...window, lines: window.lines.filter((l) => !fuel.includes(l)) }]);
    expect(missing.checks.at(-1)).toMatchObject({ printedMinor: '47420', readMinor: '22420', matches: false });
  });
});

describe('which card rows give money back (MUT-2565)', () => {
  const card = (rows: [name: string, amount: string][]) => {
    const sheet = new Sheet(1)
      .row(['לתאריך 02/11/26 כרטיס המסתיים בספרות 1234', 300, 560])
      .row(['תאריך', 520, 560], ['שם בית העסק', 330, 480], ['סכום החיוב', 100, 160])
      .row(['ב₪', 100, 160]);
    for (const [name, amount] of rows) sheet.row(['08/10/26', 520, 560], [name, 330, 480], [amount, 100, 160]);
    return readStatement([windowOf(1, sheet)]).transactions.map((r) => [r.description, r.amountMinor]);
  };

  it('a purchase with "credit" in its name is money out', () => {
    expect(card([['CHATGPT CREDIT', '20.00']])).toEqual([['CHATGPT CREDIT', '-2000']]);
  });

  it('a row named a refund, or printed negative, is money in', () => {
    const names = ['זיכוי חנות', 'החזר חנות', 'REFUND SHOP', 'REVERSAL SHOP', 'استرداد متجر', 'استرجاع متجر', 'إرجاع متجر'];
    expect(card(names.map((n) => [n, '20.00']))).toEqual(names.map((n) => [n, '2000']));
    expect(card([['CHATGPT CREDIT', '-20.00']])).toEqual([['CHATGPT CREDIT', '2000']]);
  });

  it('a bank statement keeps the sign of its column, whatever the row is named', () => {
    const sheet = new Sheet(1)
      .row(['كشف حساب بتاريخ 30/11/2026', 300, 560])
      .row(['رقم الحساب ****5678 العملة: دينار', 300, 560])
      .row(['التاريخ', 500, 560], ['البيان', 300, 480], ['مدين', 220, 280], ['دائن', 140, 200], ['الرصيد', 40, 120])
      .row(['الرصيد السابق', 300, 480], ['1,000.000', 40, 120])
      .row(['03/11/2026', 500, 560], ['CHATGPT CREDIT', 300, 480], ['10.000', 220, 280], ['990.000', 40, 120])
      .row(['04/11/2026', 500, 560], ['REFUND SHOP', 300, 480], ['10.000', 220, 280], ['980.000', 40, 120])
      .row(['05/11/2026', 500, 560], ['CHATGPT CREDIT', 300, 480], ['10.000', 140, 200], ['990.000', 40, 120]);
    expect(readStatement([windowOf(1, sheet)]).transactions.map((r) => r.amountMinor)).toEqual(['-10000', '-10000', '10000']);
  });
});

describe('rows it can’t read are returned, with the reason (MUT-791 AC2)', () => {
  const reading = readStatement([cardWithBadRows()]);

  it('returns each one with its page, its text and why', () => {
    expect(reading.unreadable).toEqual([
      { page: 1, text: '08/10/26 חנות א 4O.OO', reason: 'amount_unreadable' },
      { page: 1, text: 'חנות ב 12.00', reason: 'date_unreadable' },
      { page: 1, text: '09/10/26 חנות ג 30.00', reason: 'low_confidence' },
      { page: 1, text: '10/10/26 LONDON SHOP £ 5.00', reason: 'currency_unknown' },
    ]);
  });

  it('still reads the good row among them', () => {
    expect(reading.transactions.map((r) => [r.date, r.description, r.amountMinor, r.currency])).toEqual([['2026-10-11', 'חנות דגן', '-1800', 'ILS']]);
  });
});

describe('reading a bank statement', () => {
  it('takes money in and out from the debit and credit columns, in dinars to three decimals', () => {
    const reading = readStatement([arabicBankStatement()]);
    expect(reading).toMatchObject({ kind: 'bank', accountTail: '5678', currency: 'JOD', statementDate: '2026-11-30' });
    expect(reading.transactions.map((r) => [r.date, r.description, r.amountMinor, r.balanceMinor])).toEqual([
      ['2026-11-03', 'راتب شهر تشرين الأول', '850500', '1850500'],
      ['2026-11-05', 'فاتورة كهرباء', '-42250', '1808250'],
    ]);
  });

  it('without columns, takes the sign from the minus or the running balance, and returns a row neither settles', () => {
    const reading = readStatement([englishBankText()]);
    expect(reading).toMatchObject({ kind: 'bank', accountTail: '9012', currency: 'USD' });
    expect(reading.transactions.map((r) => [r.description, r.amountMinor])).toEqual([
      ['Coffee shop', '-450'],
      ['Refund from store', '2000'],
      ['Card payment', '-3000'],
    ]);
    // MUT-792: a row read except for its sign is returned undecided (with its unsigned amount), not unreadable.
    expect(reading.unreadable).toEqual([]);
    expect(reading.undecided).toEqual([{ page: 1, date: '2026-11-04', description: 'Mystery', amountMinor: '1000', currency: 'USD', rowKey: expect.stringMatching(/^[0-9a-f]{32}$/) }]);
    expect(reading.undecided?.[0]?.rowKey).not.toBe(reading.transactions[0]?.rowKey);
  });

  it('gives identical undecided rows their own keys, the same on a second read', () => {
    const first = readStatement([englishBankText()]);
    const again = readStatement([englishBankText()]);
    expect(again.undecided).toEqual(first.undecided);
  });
});

describe('dates', () => {
  it('a date printed without its year takes the statement’s, or the year before', () => {
    const reading = readStatement([yearlessCardText()]);
    expect(reading.transactions.map((r) => [r.date, r.amountMinor])).toEqual([
      ['2025-12-28', '-1000'],
      ['2026-01-05', '-500'],
    ]);
  });

  it('is day first unless the statement shows otherwise', () => {
    expect(dateOrderOf(datesIn('03/04/2026 12/25/2026'))).toBe('month-first');
    expect(dateOrderOf(datesIn('03/04/2026 25/12/2026'))).toBe('day-first');
    expect(dateOrderOf(datesIn('03/04/2026'))).toBe('day-first');
    expect(resolveDate(datesIn('31/02/2026')[0]!, 'day-first', null)).toBeNull();
  });

  it('never reads an amount with dots as a date', () => {
    expect(datesIn('10.05 12.17 251.11')).toEqual([]);
    expect(datesIn('01.10.2026')).toHaveLength(1);
  });
});

describe('money tokens', () => {
  it('reads signs, marks and thousands, and leaves rates and percentages out', () => {
    expect(moneyIn('₪ 1,234.50').map((m) => [m.raw, m.negative, m.currency])).toEqual([['1234.50', false, 'ILS']]);
    expect(moneyIn('-60.00').map((m) => m.negative)).toEqual([true]);
    expect(moneyIn('60.00-').map((m) => m.negative)).toEqual([true]);
    expect(moneyIn('(60.00)').map((m) => m.negative)).toEqual([true]);
    expect(moneyIn('26.26 $').map((m) => m.currency)).toEqual(['USD']);
    expect(moneyIn('שער 3.1100 עמלה 2.9% 14.75%')).toEqual([]);
    expect(moneyIn('תשלום 4 מתוך 6')).toEqual([]);
  });
});

describe('row keys (for MUT-792’s dedupe)', () => {
  it('are the same when the same statement is read again', () => {
    const first = readStatement([cardStatement()]).transactions.map((r) => r.rowKey);
    const again = readStatement([cardStatement()]).transactions.map((r) => r.rowKey);
    expect(again).toEqual(first);
    expect(new Set(first).size).toBe(first.length);
  });

  it('tell two identical purchases on one statement apart, and two cards apart', () => {
    const base = { accountTail: '1234', date: '2026-10-01', amountMinor: '-1000', currency: 'ILS' as const, description: 'Coffee' };
    expect(rowKeyOf({ ...base, occurrence: 0 })).not.toBe(rowKeyOf({ ...base, occurrence: 1 }));
    expect(rowKeyOf({ ...base, occurrence: 0 })).not.toBe(rowKeyOf({ ...base, accountTail: '9999', occurrence: 0 }));
    // Spacing and punctuation in the name don't change the key.
    expect(rowKeyOf({ ...base, occurrence: 0 })).toBe(rowKeyOf({ ...base, description: '  coffee. ', occurrence: 0 }));
  });
});
