import { describe, expect, it } from 'vitest';
import type { DocumentsPreference } from '../../issuing/documents-due.js';
import { parseSearch } from '../../issuing/list-filter.js';
import { matchesAmount, undocumentedAmounts, type AmountsInput, type AmountsPayment, type AmountsReceivable } from '../undocumented-amounts.js';

/** MUT-2386: each amount once, per currency, written-off money out. Amounts below are in minor units of 100. */
const PACK = { currency: { base: 'ILS', issuing: ['ILS', 'USD'] } } as never;
const TODAY = '2026-12-22';

const owed = (over: Partial<AmountsReceivable> = {}): AmountsReceivable => ({
  id: 'r1', number: 'CHG-2026-0001', customerId: 'c1', customerName: 'Rami Haddad', title: 'Website', origin: 'ADJUSTMENT', currency: 'ILS',
  grossMinor: 100n, paidMinor: 0n, creditedMinor: 0n, writtenOffMinor: 0n, postingDate: '2026-12-01', dueDate: '2026-12-31', notForInvoice: false,
  deleted: false, documented: false, taxInvoiceId: null, paymentRequestId: null, externalInvoice: false, ...over,
});

const received = (over: Partial<AmountsPayment> = {}): AmountsPayment => {
  const allocations = over.allocations ?? [];
  return {
    id: 'p1', number: 'PAY-2026-0001', customerId: 'c1', customerName: 'Rami Haddad', origin: 'CAPTURE', status: 'POSTED', currency: 'ILS',
    amountMinor: 100n, receivedOn: '2026-12-02', notForInvoice: false, receiptNumber: null, documented: false, externalInvoice: false,
    allocatedMinor: allocations.reduce((sum, a) => sum + a.amountMinor, 0n), allocations, ...over,
  };
};

const book = (receivables: AmountsReceivable[], payments: AmountsPayment[] = [], over: Partial<AmountsInput> = {}): AmountsInput => ({
  dealerType: 'COMPANY', defaultPreference: 'ON_PAYMENT', preferences: new Map(), receivables, payments, ...over,
});

const rows = (input: AmountsInput) => undocumentedAmounts(input, PACK, TODAY);
const brief = (input: AmountsInput) => rows(input).map((r) => [r.source, r.id, r.amountMinor, r.leftMinor, r.state]);
const on = (receivableId: string, amountMinor: bigint) => ({ receivableId, amountMinor });

describe('undocumented Owed', () => {
  it('is one row to collect while open', () => {
    expect(brief(book([owed()]))).toEqual([['owed', 'r1', 100n, 100n, 'TO_COLLECT']]);
  });

  it('counts its undocumented payments, so the payment is no row of its own', () => {
    expect(brief(book([owed({ paidMinor: 40n })], [received({ amountMinor: 40n, allocations: [on('r1', 40n)] })]))).toEqual([['owed', 'r1', 100n, 60n, 'PARTLY_COLLECTED']]);
    expect(brief(book([owed({ paidMinor: 100n })], [received({ allocations: [on('r1', 100n)] })]))).toEqual([['owed', 'r1', 100n, 0n, 'COLLECTED']]);
  });

  it('owing 100 with a receipt for 40 is an entry of 60 beside the receipt', () => {
    expect(brief(book([owed({ paidMinor: 40n })], [received({ amountMinor: 40n, documented: true, allocations: [on('r1', 40n)] })]))).toEqual([['owed', 'r1', 60n, 60n, 'TO_COLLECT']]);
  });

  it('a receipt paying a billed Owed and an unbilled one leaves the unbilled one its open rest only (ADR-730, accepted)', () => {
    const input = book(
      [owed({ documented: true, paidMinor: 100n }), owed({ id: 'r2', paidMinor: 30n, grossMinor: 80n })],
      [received({ amountMinor: 130n, documented: true, allocations: [on('r1', 100n), on('r2', 30n)] })],
    );
    expect(brief(input)).toEqual([['owed', 'r2', 50n, 50n, 'TO_COLLECT']]);
  });

  it('paid in full by documented money is no row', () => {
    expect(brief(book([owed({ paidMinor: 100n })], [received({ documented: true, allocations: [on('r1', 100n)] })]))).toEqual([]);
  });

  it.each([
    ['a tax invoice', { documented: true }],
    ['a live payment request', { paymentRequestId: 'd1' }],
    ['an outside invoice', { externalInvoice: true }],
    ['a document’s own posting', { origin: 'ISSUED_DOCUMENT' as const }],
    ['a deleted entry', { deleted: true }],
  ])('is no row with %s, and a payment on it is none either', (_name, over) => {
    expect(brief(book([owed({ paidMinor: 40n, ...over })], [received({ amountMinor: 40n, allocations: [on('r1', 40n)] })]))).toEqual([]);
  });

  it('never holds written-off money, part or whole', () => {
    expect(brief(book([owed({ writtenOffMinor: 30n })]))).toEqual([['owed', 'r1', 70n, 70n, 'TO_COLLECT']]);
    expect(brief(book([owed({ writtenOffMinor: 100n })]))).toEqual([]);
    expect(brief(book([owed({ paidMinor: 40n, writtenOffMinor: 60n })], [received({ amountMinor: 40n, allocations: [on('r1', 40n)] })]))).toEqual([['owed', 'r1', 40n, 0n, 'COLLECTED']]);
  });

  it('never holds credited money', () => {
    expect(brief(book([owed({ creditedMinor: 25n })]))).toEqual([['owed', 'r1', 75n, 75n, 'TO_COLLECT']]);
    expect(brief(book([owed({ creditedMinor: 100n })]))).toEqual([]);
  });

  it('is overdue only while something is left past its due date', () => {
    expect(rows(book([owed({ dueDate: '2026-12-21' })]))[0]!.overdue).toBe(true);
    expect(rows(book([owed({ dueDate: TODAY })]))[0]!.overdue).toBe(false);
    expect(rows(book([owed({ dueDate: '2026-01-01', paidMinor: 100n })], [received({ allocations: [on('r1', 100n)] })]))[0]!.overdue).toBe(false);
  });
});

describe('undocumented Received', () => {
  it('is its unallocated money, collected', () => {
    expect(brief(book([], [received()]))).toEqual([['received', 'p1', 100n, 0n, 'COLLECTED']]);
  });

  it('over a billed Owed is no row', () => {
    expect(brief(book([owed({ documented: true, paidMinor: 100n })], [received({ allocations: [on('r1', 100n)] })]))).toEqual([]);
  });

  it('paying two Owed with a remainder shows each Owed once and the remainder once', () => {
    const input = book(
      [owed({ paidMinor: 50n, grossMinor: 50n }), owed({ id: 'r2', paidMinor: 30n, grossMinor: 80n })],
      [received({ allocations: [on('r1', 50n), on('r2', 30n)] })],
    );
    // Newest day first: the Received (Dec 2), then the two Owed (Dec 1) by id.
    expect(brief(input)).toEqual([
      ['received', 'p1', 20n, 0n, 'COLLECTED'],
      ['owed', 'r2', 80n, 50n, 'PARTLY_COLLECTED'],
      ['owed', 'r1', 50n, 0n, 'COLLECTED'],
    ]);
  });

  it('leaves out money refunded to the client', () => {
    expect(brief(book([], [received({ allocatedMinor: 30n })]))).toEqual([['received', 'p1', 70n, 0n, 'COLLECTED']]);
    expect(brief(book([], [received({ allocatedMinor: 100n })]))).toEqual([]);
  });

  it('keeps a share’s documented money out, on the Owed and after its allocation is released', () => {
    const shared = { documentedShares: ['r1'], shareDocumentMinor: new Map([['r1', 60n]]) };
    expect(brief(book([owed({ grossMinor: 60n, paidMinor: 60n }), owed({ id: 'r2', grossMinor: 40n, paidMinor: 40n })], [received({ ...shared, allocations: [on('r1', 60n), on('r2', 40n)] })]))).toEqual([['owed', 'r2', 40n, 0n, 'COLLECTED']]);
    // r1's allocation released: its 60 still has its document, so only the rest is a row.
    expect(brief(book([], [received({ ...shared, amountMinor: 100n, allocations: [] })]))).toEqual([['received', 'p1', 40n, 0n, 'COLLECTED']]);
  });

  it.each([
    ['a document', { documented: true }],
    ['an outside invoice', { externalInvoice: true }],
    ['a reversal', { status: 'REVERSED' as const }],
    ['a document’s own posting', { origin: 'ISSUED_DOCUMENT' as const }],
  ])('is no row with %s', (_name, over) => {
    expect(brief(book([], [received(over)]))).toEqual([]);
  });

  it('keeps currencies apart', () => {
    expect(rows(book([owed()], [received({ currency: 'USD' })])).map((r) => [r.currency, r.amountMinor])).toEqual([['USD', 100n], ['ILS', 100n]]);
  });
});

describe('the mark', () => {
  const markOf = (input: AmountsInput) => rows(input).map((r) => r.mark);
  const preference = (value: DocumentsPreference) => ({ preferences: new Map([['c1', value]]) });

  it('is To issue while the entry’s document is due, To attach while the profile issues elsewhere', () => {
    expect(markOf(book([owed()], [], preference('TAX_INVOICE_FIRST')))).toEqual(['TO_ISSUE']);
    expect(markOf(book([owed()], [], { ...preference('TAX_INVOICE_FIRST'), issuesElsewhere: true }))).toEqual(['TO_ATTACH']);
    expect(markOf(book([], [received()]))).toEqual(['TO_ISSUE']);
  });

  it('is To issue on an Owed whose payment waits on To issue (the default client)', () => {
    expect(markOf(book([owed({ paidMinor: 100n })], [received({ allocations: [on('r1', 100n)] })]))).toEqual(['TO_ISSUE']);
  });

  it('is Without document when marked not for invoice, on each side', () => {
    expect(markOf(book([owed({ notForInvoice: true })], [], preference('TAX_INVOICE_FIRST')))).toEqual(['WITHOUT_DOCUMENT']);
    expect(markOf(book([], [received({ notForInvoice: true })]))).toEqual(['WITHOUT_DOCUMENT']);
  });

  it('is Without document when none is due', () => {
    expect(markOf(book([owed()]))).toEqual(['WITHOUT_DOCUMENT']);
    expect(markOf(book([], [received()], preference('NO_DOCUMENT')))).toEqual(['WITHOUT_DOCUMENT']);
  });
});

describe('filters', () => {
  const input = book(
    [owed({ dueDate: '2026-12-10' }), owed({ id: 'r2', number: 'CHG-2026-0002', customerId: 'c2', customerName: 'Lina', currency: 'USD', grossMinor: 5000n, postingDate: '2026-11-01' })],
    [received()],
  );
  const ids = (filter: Parameters<typeof matchesAmount>[1]) => rows(input).filter((r) => matchesAmount(r, filter)).map((r) => r.id);

  it('has the documents list’s meanings', () => {
    expect(ids({ state: 'unpaid' })).toEqual(['r1', 'r2']);
    expect(ids({ state: 'overdue' })).toEqual(['r1']);
    expect(ids({ state: 'paid' })).toEqual(['p1']);
    expect(ids({ customerId: 'c2' })).toEqual(['r2']);
    expect(ids({ currency: 'USD' })).toEqual(['r2']);
    expect(ids({ from: '2026-12-02' })).toEqual(['p1']);
    expect(ids({ to: '2026-11-30' })).toEqual(['r2']);
    expect(ids({ search: parseSearch('lina') })).toEqual(['r2']);
    expect(ids({ search: parseSearch('chg-2026-0002') })).toEqual(['r2']);
    expect(ids({ search: parseSearch('50') })).toEqual(['r2']);
    expect(ids({ amountRange: { minMinor: 101n } })).toEqual(['r2']);
  });
});

/** A seeded generator, so a failure repeats. */
function random(seed: number) {
  let s = seed;
  const next = () => (s = (s * 48271) % 2147483647) / 2147483647;
  return { int: (n: number) => Math.floor(next() * n), bool: (p = 0.5) => next() < p };
}

describe('property: documents plus entries are the book, once', () => {
  it('holds per currency over many mixed books', () => {
    for (let seed = 1; seed <= 500; seed += 1) {
      const rnd = random(seed);
      const receivables = Array.from({ length: 1 + rnd.int(6) }, (_, i) => {
        const gross = BigInt(1 + rnd.int(200));
        const credited = rnd.bool(0.2) ? BigInt(rnd.int(Number(gross) + 1)) : 0n;
        return owed({
          id: `r${i}`, currency: rnd.bool() ? 'ILS' : 'USD', grossMinor: gross, creditedMinor: credited,
          documented: rnd.bool(0.2), paymentRequestId: rnd.bool(0.1) ? 'd' : null, externalInvoice: rnd.bool(0.1),
          origin: rnd.bool(0.1) ? 'ISSUED_DOCUMENT' : 'ADJUSTMENT', notForInvoice: rnd.bool(0.2),
        });
      });
      const room = new Map(receivables.map((r) => [r.id, r.grossMinor - r.creditedMinor]));
      const payments = Array.from({ length: rnd.int(6) }, (_, i) => {
        const currency = rnd.bool() ? 'ILS' : 'USD';
        const amount = BigInt(1 + rnd.int(300));
        let free = amount;
        const allocations: Array<{ receivableId: string; amountMinor: bigint }> = [];
        for (const r of receivables) {
          const open = room.get(r.id)!;
          if (r.currency !== currency || open === 0n || free === 0n || !rnd.bool()) continue;
          const take = 1n + BigInt(rnd.int(Number(open < free ? open : free)));
          allocations.push({ receivableId: r.id, amountMinor: take });
          room.set(r.id, open - take);
          free -= take;
        }
        return received({ id: `p${i}`, currency, amountMinor: amount, allocations, documented: rnd.bool(0.25), externalInvoice: rnd.bool(0.1) });
      });
      // Part or all of what stayed open is written off.
      const book_ = receivables.map((r) => {
        const open = room.get(r.id)!;
        return { ...r, paidMinor: r.grossMinor - r.creditedMinor - open, writtenOffMinor: rnd.bool(0.3) ? BigInt(rnd.int(Number(open) + 1)) : 0n };
      });

      const billed = (r: AmountsReceivable) => r.documented || !!r.paymentRequestId || r.externalInvoice || r.origin === 'ISSUED_DOCUMENT';
      const expected: Record<string, bigint> = { ILS: 0n, USD: 0n };
      // What has no document: the open rest of each unbilled Owed, and undocumented money not spent on a billed one.
      for (const r of book_) if (!billed(r)) expected[r.currency]! += r.grossMinor - r.creditedMinor - r.paidMinor - r.writtenOffMinor;
      for (const p of payments) {
        if (p.documented || p.externalInvoice) continue;
        const onBilled = p.allocations.filter((a) => billed(book_.find((r) => r.id === a.receivableId)!)).reduce((sum, a) => sum + a.amountMinor, 0n);
        expected[p.currency]! += p.amountMinor - onBilled;
      }
      const actual: Record<string, bigint> = { ILS: 0n, USD: 0n };
      const out = rows(book(book_, payments));
      for (const row of out) {
        expect(row.amountMinor > 0n, `seed ${seed}`).toBe(true);
        actual[row.currency]! += row.amountMinor;
      }
      expect(actual, `seed ${seed}`).toEqual(expected);
      expect(new Set(out.map((r) => r.id)).size, `seed ${seed}`).toBe(out.length);
    }
  });
});
