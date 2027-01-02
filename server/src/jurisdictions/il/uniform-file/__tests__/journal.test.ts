import { describe, expect, it } from 'vitest';
import { buildJournal, incomeBuckets, type JournalEntry, type JournalInput } from '../journal.js';
import { CUSTOMER_KEY, doc, expense, line, shekels } from './books-fixtures.js';

/** MUT-1156 (ADR-397): the cash-basis, double-entry journal from documents and expenses. */

const input = (over: Partial<JournalInput> = {}): JournalInput => ({
  dealerType: 'COMPANY', documents: [], expenses: [], categories: new Map(), originals: new Map(), settled: new Set(), refunds: new Map(), ...over,
});

/** `D account amount` / `C account amount` per line, to compare entries at a glance. */
const shape = (e: JournalEntry) => e.lines.map((l) => `${l.side} ${l.account} ${l.minor}`);
const sum = (e: JournalEntry, side: 'D' | 'C') => e.lines.filter((l) => l.side === side).reduce((s, l) => s + l.minor, 0n);

describe('buildJournal (cash basis, double entry)', () => {
  it('an invoice-receipt: money in, income per rate, output VAT; the customer is untouched', () => {
    const d = doc('TAX_INVOICE_RECEIPT', 8);
    const { entries, accounts } = buildJournal(input({ documents: [d] }));
    expect(entries).toHaveLength(1);
    expect(shape(entries[0]!)).toEqual(['D BANK 118000', 'C INC1800 100000', 'C VATOUT 18000']);
    expect(entries[0]!.ref).toEqual({ number: '8', type: 320 });
    expect([...accounts.keys()].sort()).toEqual(['BANK', 'INC1800', 'VATOUT']);
  });

  it('MUT-1322 (ADR-705): withholding: the money in, the withheld part on the withholding account, the rest as before', () => {
    const bankLine = (amountMinor: bigint) => [{ index: 0, method: 'BANK' as const, amountMinor, receivedOn: '2026-03-10', reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, paymentId: null, chequeId: null }];
    const receipt = doc('RECEIPT', 9, { lines: [line('תשלום', 10_000, true)] });
    const withheld = { ...receipt, withheldMinor: 50_000n, paymentLines: bankLine(950_000n) };
    const { entries, accounts } = buildJournal(input({ documents: [withheld] }));
    expect(shape(entries[0]!)).toEqual(['D BANK 950000', 'D WHTREC 50000', `C ${CUSTOMER_KEY} 1000000`]);
    expect(accounts.get('WHTREC')).toMatchObject({ name: 'ניכוי במקור מלקוחות', group: { code: '130' }, pnl: false });
    const ir = doc('TAX_INVOICE_RECEIPT', 10);
    const irWithheld = { ...ir, withheldMinor: 5_900n, paymentLines: bankLine(118_000n - 5_900n) };
    expect(shape(buildJournal(input({ documents: [irWithheld] })).entries[0]!)).toEqual(['D BANK 112100', 'D WHTREC 5900', 'C INC1800 100000', 'C VATOUT 18000']);
    // A record with no lines of its own reads its one line as the money (gross − withheld).
    const legacy = { ...ir, withheldMinor: 5_900n };
    expect(shape(buildJournal(input({ documents: [legacy] })).entries[0]!)).toEqual(['D BANK 112100', 'D WHTREC 5900', 'C INC1800 100000', 'C VATOUT 18000']);
  });

  it('MUT-1273: card money is debited to the card account, not the bank', () => {
    const { entries, accounts } = buildJournal(input({ documents: [doc('TAX_INVOICE_RECEIPT', 1, { method: 'CARD' as 'BANK' })] }));
    expect(shape(entries[0]!)[0]).toMatch(/^D CARDS /);
    expect([...accounts.keys()]).toContain('CARDS');
  });

  it('cash goes to the cash account', () => {
    const { entries } = buildJournal(input({ documents: [doc('TAX_INVOICE_RECEIPT', 1, { method: 'CASH' })] }));
    expect(entries[0]!.lines[0]).toMatchObject({ account: 'CASH', side: 'D' });
  });

  it('a payment request posts nothing; a tax invoice posts only once its Owed is settled', () => {
    const request = doc('PAYMENT_REQUEST', 1);
    const open = doc('TAX_INVOICE', 2);
    const paid = doc('TAX_INVOICE', 3);
    const { entries } = buildJournal(input({ documents: [request, open, paid], settled: new Set([paid.id]) }));
    expect(entries.map((e) => e.ref?.number)).toEqual(['3']);
    expect(shape(entries[0]!)).toEqual([`D ${CUSTOMER_KEY} 118000`, 'C INC1800 100000', 'C VATOUT 18000']);
  });

  it('a receipt moves money against the customer; an exempt dealer books it as exempt income', () => {
    const receipt = doc('RECEIPT', 4, { method: 'CASH', customerId: null, customer: {}, lines: [line('דמי טיפול', 350, true)] });
    expect(shape(buildJournal(input({ documents: [receipt] })).entries[0]!)).toEqual(['D CASH 35000', 'C 0 35000']);
    expect(shape(buildJournal(input({ dealerType: 'EXEMPT', documents: [receipt] })).entries[0]!)).toEqual(['D CASH 35000', 'C INC0 35000']);
  });

  it('MUT-2167: a receipt, then the tax invoice for its amount: income and VAT once (by the 305), the customer back to zero, no base cited', () => {
    const receipt = doc('RECEIPT', 5, { lines: [line('Sprint', 1180, true)] });
    const invoice = doc('TAX_INVOICE', 6, { originalId: receipt.id });
    const { entries } = buildJournal(input({ documents: [receipt, invoice], settled: new Set([invoice.id]), originals: new Map([[receipt.id, { docType: 'RECEIPT', number: 5 }]]) }));
    expect(entries.map(shape)).toHaveLength(2);
    expect(entries.map(shape)).toContainEqual([`D BANK 118000`, `C ${CUSTOMER_KEY} 118000`]);
    expect(entries.map(shape)).toContainEqual([`D ${CUSTOMER_KEY} 118000`, 'C INC1800 100000', 'C VATOUT 18000']);
    expect(entries.find((e) => e.ref.type === 305)!.base).toBeNull();
    const all = entries.flatMap((e) => e.lines);
    const net = (account: string) => all.filter((l) => l.account === account).reduce((n, l) => n + (l.side === 'C' ? l.minor : -l.minor), 0n);
    expect(net(CUSTOMER_KEY)).toBe(0n);
    expect(net('INC1800')).toBe(100000n);
    expect(net('VATOUT')).toBe(18000n);
  });

  it('MUT-2168: a tax invoice billing part of a transaction invoice posts income and VAT once, when its Owed settles; the 300 posts nothing', () => {
    const request = doc('PAYMENT_REQUEST', 20, { lines: [line('Project', 1000)] });
    const share = doc('TAX_INVOICE', 21, { originalId: request.id, lines: [line('Project, first half', 500)] });
    const originals = new Map([[request.id, { docType: 'PAYMENT_REQUEST', number: 20 }]]);
    expect(buildJournal(input({ documents: [request, share], originals })).entries).toEqual([]);
    const { entries } = buildJournal(input({ documents: [request, share], originals, settled: new Set([share.id]) }));
    expect(entries.map((e) => [e.ref.type, e.ref.number])).toEqual([[305, '21']]);
    expect(shape(entries[0]!)).toEqual([`D ${CUSTOMER_KEY} 59000`, 'C INC1800 50000', 'C VATOUT 9000']);
    expect(entries[0]!.base).toBeNull();
  });

  it('a credit note reverses the income and VAT against the customer, naming its tax invoice; a refund pays it out', () => {
    const original = doc('TAX_INVOICE_RECEIPT', 5);
    const credit = doc('CREDIT_NOTE', 2, { originalId: original.id, refundId: 'r1', lines: [line('זיכוי', 50)] });
    const originals = new Map([[original.id, { docType: 'TAX_INVOICE_RECEIPT', number: 5 }]]);
    const { entries } = buildJournal(input({ documents: [credit], originals, refunds: new Map([['r1', { amountMinor: shekels(40), currency: 'ILS', method: 'CASH' as const }]]) }));
    expect(shape(entries[0]!)).toEqual(['D INC1800 5000', 'D VATOUT 900', `C ${CUSTOMER_KEY} 5900`, `D ${CUSTOMER_KEY} 4000`, 'C CASH 4000']);
    expect(entries[0]!.ref).toEqual({ number: '2', type: 330 });
    expect(entries[0]!.base).toEqual({ number: '5', type: 320 });
  });

  it('MUT-2873: part of a dollar note refunded is converted at the note\'s rate, never past it; another currency stops the file', () => {
    const original = doc('TAX_INVOICE_RECEIPT', 5);
    // ₪59 in shekels, $15.95 on the note itself.
    const credit = { ...doc('CREDIT_NOTE', 2, { originalId: original.id, refundId: 'r1', lines: [line('זיכוי', 50)] }), currency: 'ILS', fxRate: '3.70000000', foreign: { currency: 'USD', grossMinor: 1_595n } };
    const originals = new Map([[original.id, { docType: 'TAX_INVOICE_RECEIPT', number: 5 }]]);
    const back = (amountMinor: bigint, currency = 'USD') => buildJournal(input({ documents: [credit], originals, refunds: new Map([['r1', { amountMinor, currency, method: 'CASH' as const }]]) })).entries[0]!.lines.slice(-1)[0]!.minor;
    expect(back(1_000n)).toBe(3_700n);
    expect(back(1_595n)).toBe(5_900n);
    expect(() => back(1_000n, 'EUR')).toThrow('uniform file: the refund of credit note 2');
  });

  it('a credit note against a tax invoice that never posted income has no income to reverse', () => {
    const original = doc('TAX_INVOICE', 6);
    const credit = doc('CREDIT_NOTE', 3, { originalId: original.id });
    const originals = new Map([[original.id, { docType: 'TAX_INVOICE', number: 6 }]]);
    expect(buildJournal(input({ documents: [credit], originals })).entries).toEqual([]);
    expect(buildJournal(input({ documents: [original, credit], originals, settled: new Set([original.id]) })).entries.map((e) => e.ref?.type)).toEqual([305, 330]);
  });

  it('income splits per VAT rate, the document discount spread over the rates, and adds up to the document', () => {
    const d = doc('TAX_INVOICE_RECEIPT', 9, { discount: shekels(100), lines: [line('שעות', 1000), line('נסיעה', 120, true)] });
    const buckets = incomeBuckets(d);
    expect(buckets.map((b) => b.rate)).toEqual([0, 1800]);
    expect(buckets.reduce((s, b) => s + b.net, 0n)).toBe(d.netMinor);
    expect(buckets.reduce((s, b) => s + b.vat, 0n)).toBe(d.vatMinor);
    const [entry] = buildJournal(input({ documents: [d] })).entries;
    expect(entry!.lines.map((l) => l.account)).toEqual(['BANK', 'INC0', 'INC1800', 'VATOUT']);
  });

  it('an expense in shekels: its category and input VAT against expense payments', () => {
    const categories = new Map([['11111111-2222-4333-8444-555555555555', 'משרד']]);
    const { entries, accounts } = buildJournal(input({ expenses: [expense('e1', { categoryId: '11111111-2222-4333-8444-555555555555' })], categories }));
    expect(shape(entries[0]!)).toEqual(['D EXP111111112222 10000', 'D VATIN 1800', 'C EXPPAY 11800']);
    expect(accounts.get('EXP111111112222')).toMatchObject({ name: 'משרד', pnl: true });
    expect(entries[0]!.ref).toEqual({ number: 'e1', type: 0 });
  });

  it('an expense with no VAT recorded, an uncategorised one and an exempt dealer book the whole amount', () => {
    const plain = expense('e2', { netMinor: null, vatMinor: null });
    expect(shape(buildJournal(input({ expenses: [plain] })).entries[0]!)).toEqual(['D EXPNOCAT 11800', 'C EXPPAY 11800']);
    expect(shape(buildJournal(input({ dealerType: 'EXEMPT', expenses: [expense('e3')] })).entries[0]!)).toEqual(['D EXPNOCAT 11800', 'C EXPPAY 11800']);
  });

  it('an expense in another currency is left out and counted', () => {
    const journal = buildJournal(input({ expenses: [expense('e4', { currency: 'USD' }), expense('e5')] }));
    expect(journal.entries).toHaveLength(1);
    expect(journal.foreignExpenses).toBe(1);
  });

  it('every entry balances, whatever the mix, and entries run by date with documents before expenses', () => {
    const invoice = doc('TAX_INVOICE', 1, { documentDate: '2026-03-12' });
    const documents = [
      doc('TAX_INVOICE_RECEIPT', 2, { documentDate: '2026-03-11', discount: shekels(33), lines: [line('a', 99.99), line('b', 0.01, true)] }),
      invoice,
      doc('CREDIT_NOTE', 1, { documentDate: '2026-03-13', originalId: invoice.id, lines: [line('z', 10)] }),
      doc('RECEIPT', 1, { documentDate: '2026-03-12', method: 'CASH' }),
    ];
    const { entries } = buildJournal(input({ documents, expenses: [expense('e6', { occurredOn: '2026-03-11' })], settled: new Set([invoice.id]), originals: new Map([[invoice.id, { docType: 'TAX_INVOICE', number: 1 }]]) }));
    for (const e of entries) expect(sum(e, 'D'), e.label).toBe(sum(e, 'C'));
    expect(entries.map((e) => e.date)).toEqual([...entries.map((e) => e.date)].sort());
    expect(entries.map((e) => e.ref?.number)).toEqual(['2', 'e6', '1', '1', '1']);
  });
});
