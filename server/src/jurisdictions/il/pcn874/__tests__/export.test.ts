import { readFileSync, writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { vatPeriodFromKey } from '../../vat-periods.js';
import { buildPcn874, CLOSING_WIDTH, HEADER_WIDTH, TRANSACTION_WIDTH, toShekels, vatDetailedAvailability, type ExpenseForPcn874, type IssuedForPcn874, type Pcn874Input } from '../index.js';

const FIXTURE = fileURLToPath(new URL('../../../../../../docs/operations/tax-authority/pcn874/fixture/PCN874.TXT', import.meta.url));

// Valid check digits (tax-id.ts): the business, a customer, two suppliers.
const DEALER = '514713288';
const CUSTOMER = '513257907';
const SUPPLIER_A = '516144813';
const SUPPLIER_B = '000000018';

const period = vatPeriodFromKey('2026-B5')!; // September–October 2026

function sale(over: Partial<IssuedForPcn874>): IssuedForPcn874 {
  return { docType: 'TAX_INVOICE', number: 1, documentDate: '2026-09-10', currency: 'ILS', netMinor: 1_000_00n, vatMinor: 180_00n, customer: { taxId: CUSTOMER }, allocationNumber: null, subtotalMinor: 0n, discountMinor: 0n, grossMinor: 0n, baseCurrency: null, netBaseMinor: null, vatBaseMinor: null, grossBaseMinor: null, ...over };
}

function cost(over: Partial<ExpenseForPcn874>): ExpenseForPcn874 {
  return { id: 'e1', occurredOn: '2026-09-15', currency: 'ILS', amountMinor: 590_00n, netMinor: 500_00n, vatMinor: 90_00n, vendorId: 'va', allocationNumber: null, approval: 'APPROVED', deletedAt: null, ...over };
}

/** The fixture business: two invoices with allocation numbers, a walk-in invoice-receipt, a credit note, a receipt and a payment request (absent), three expenses (one without a supplier number). */
const fixture: Pcn874Input = {
  dealer: DEALER,
  period,
  generatedOn: '2026-11-02',
  issued: [
    sale({ number: 1, documentDate: '2026-09-03', netMinor: 12_000_00n, vatMinor: 2_160_00n, allocationNumber: '123456789' }),
    sale({ docType: 'TAX_INVOICE_RECEIPT', number: 2, documentDate: '2026-09-20', netMinor: 25_000_40n, vatMinor: 4_500_07n, allocationNumber: 'IL2026000987654321' }),
    sale({ docType: 'TAX_INVOICE_RECEIPT', number: 3, documentDate: '2026-10-01', netMinor: 300_50n, vatMinor: 54_09n, customer: { name: 'Walk-in' } }),
    sale({ docType: 'CREDIT_NOTE', number: 4, documentDate: '2026-10-12', netMinor: 1_000_00n, vatMinor: 180_00n }),
    sale({ docType: 'TAX_INVOICE', number: 5, documentDate: '2026-10-20', netMinor: 4_000_00n, vatMinor: 0n }),
    sale({ docType: 'RECEIPT', number: 6, documentDate: '2026-10-21' }),
    sale({ docType: 'PAYMENT_REQUEST', number: 7, documentDate: '2026-10-22' }),
    sale({ number: 8, documentDate: '2026-11-01' }),
  ],
  expenses: [
    cost({ id: 'e1', occurredOn: '2026-09-15', allocationNumber: '555666777' }),
    cost({ id: 'e2', occurredOn: '2026-10-05', vendorId: 'vb', amountMinor: 1_180_00n, netMinor: 1_000_00n, vatMinor: 180_00n }),
    cost({ id: 'e3', occurredOn: '2026-10-06', vendorId: 'vnone' }),
    cost({ id: 'e4', occurredOn: '2026-10-07', approval: 'PENDING' }),
    cost({ id: 'e5', occurredOn: '2026-10-08', vatMinor: 0n, netMinor: 590_00n }),
  ],
  vendorRegistrations: new Map([['va', SUPPLIER_A], ['vb', SUPPLIER_B], ['vnone', null]]),
};

const linesOf = (bytes: Uint8Array) => new TextDecoder().decode(bytes).split('\r\n').slice(0, -1);

describe('MUT-2874: a client abroad', () => {
  it('is never reported with an Israeli VAT number, whatever digits its own number has', () => {
    const line = (customer: IssuedForPcn874['customer']) => {
      const l = linesOf(buildPcn874({ ...fixture, issued: [sale({ customer })], expenses: [] }).bytes)[1]!;
      return [l[0], l.slice(1, 10)];
    };
    expect(line({ taxId: CUSTOMER, country: 'CY' })).toEqual(['L', '000000000']);
    expect(line({ taxId: '18', country: 'US' })).toEqual(['L', '000000000']);
    expect(line({ taxId: CUSTOMER, country: 'IL' })).toEqual(['S', CUSTOMER]);
    expect(line({ taxId: CUSTOMER })).toEqual(['S', CUSTOMER]);
  });
});

/** A USD 10,000 + VAT invoice frozen at 3.70: ₪37,000 and ₪6,660 on the legal document. */
const usd = (over: Partial<IssuedForPcn874> = {}) =>
  sale({ currency: 'USD', netMinor: 10_000_00n, vatMinor: 1_800_00n, baseCurrency: 'ILS', netBaseMinor: 37_000_00n, vatBaseMinor: 6_660_00n, grossBaseMinor: 43_660_00n, ...over } as Partial<IssuedForPcn874>);

describe('a document in a foreign currency', () => {
  const of = (issued: IssuedForPcn874[]) => linesOf(buildPcn874({ ...fixture, issued, expenses: [] }).bytes);
  const net = (line: string) => line.slice(-19, -9);
  const vat = (line: string) => line.slice(-29, -20);

  it('is written in the shekels frozen at issue, on its line and in the header totals, and a credit note takes them off', () => {
    const [header, invoice, note] = of([usd({ number: 1 }), usd({ docType: 'CREDIT_NOTE', number: 2, netMinor: 1_000_00n, vatMinor: 180_00n, netBaseMinor: 3_700_00n, vatBaseMinor: 666_00n, grossBaseMinor: 4_366_00n } as Partial<IssuedForPcn874>)]);
    expect([vat(invoice!), net(invoice!)]).toEqual(['000006660', '0000037000']);
    expect([vat(note!), net(note!)]).toEqual(['000000666', '0000003700']);
    expect(note!.slice(-20, -19)).toBe('-');
    // Header: 37,000 − 3,700 sales and 6,660 − 666 VAT.
    expect(header).toContain('+00000033300+000005994');
  });

  it('with no shekel figures on record refuses the whole file, naming the document', () => {
    const bare = sale({ currency: 'USD', number: 7 });
    expect(() => of([sale({ number: 1 }), bare])).toThrow('pcn874: tax invoice 7 of 2026-09-10 is in USD with no shekel figures on record; no file is made for this period');
  });
});


describe('PCN874 (MUT-1323)', () => {
  const file = buildPcn874(fixture);
  const lines = linesOf(file.bytes);

  it('matches the fixture business file byte for byte (AC6)', () => {
    if (process.env['UPDATE_PCN874_FIXTURE']) writeFileSync(FIXTURE, file.bytes);
    expect(Buffer.from(file.bytes).equals(readFileSync(FIXTURE))).toBe(true);
    expect(file.filename).toBe(`PCN874-${DEALER}-202609.txt`);
  });

  it('writes fixed-width records: O, the details, X; CRLF', () => {
    expect(lines[0]).toHaveLength(HEADER_WIDTH);
    expect(lines.slice(1, -1).every((l) => l.length === TRANSACTION_WIDTH)).toBe(true);
    expect(lines.at(-1)).toBe(`X${DEALER}`);
    expect(lines.at(-1)).toHaveLength(CLOSING_WIDTH);
  });

  it('lists 305/320/330 in the period only; receipts and payment requests never (AC4)', () => {
    expect(file.sales).toBe(5);
    const refs = lines.slice(1, 1 + file.sales).map((l) => Number(l.slice(22, 31)));
    expect(refs).toEqual([1, 2, 3, 4, 5]);
  });

  it('writes sales: customer, allocation (last 9 digits), walk-in as L, credit note negative', () => {
    const [first, second, walkIn, credit] = lines.slice(1, 5);
    expect(first).toBe(['S', CUSTOMER, '20260903', '0000', '000000001', '000002160', '+', '0000012000', '123456789'].join(''));
    expect(second!.slice(-9)).toBe('987654321');
    expect(second!.slice(31, 41)).toBe('000004500+'); // 4,500.07 → 4,500
    expect(walkIn!.slice(0, 10)).toBe('L000000000');
    expect(credit!.slice(40, 41)).toBe('-');
  });

  it('writes inputs with the supplier number and allocation; leaves out and counts one without a supplier number (AC5)', () => {
    expect(file.inputs).toBe(2);
    expect(file.excluded).toBe(1);
    const inputs = lines.slice(1 + file.sales, -1);
    expect(inputs[0]).toBe(['T', SUPPLIER_A, '20260915', '0000', '000000000', '000000090', '+', '0000000500', '555666777'].join(''));
    expect(inputs[1]!.slice(1, 10)).toBe(SUPPLIER_B);
  });

  it('header totals equal the lines (AC3)', () => {
    const h = lines[0]!;
    expect(h.slice(0, 17)).toBe(`O${DEALER}2026091`);
    expect(h.slice(17, 25)).toBe('20261102');
    // taxable sales 12000 + 25000 + 301 − 1000 = 36301; VAT 2160 + 4500 + 54 − 180 = 6534
    expect(h.slice(25, 37)).toBe('+00000036301');
    expect(h.slice(37, 47)).toBe('+000006534');
    expect(h.slice(69, 78)).toBe('000000005');
    expect(h.slice(78, 90)).toBe('+00000004000');
    expect(h.slice(90, 100)).toBe('+000000270'); // 90 + 180
    expect(h.slice(110, 119)).toBe('000000002');
    expect(h.slice(119)).toBe('+00000006264');
  });

  it('rounds agorot to whole shekels, half away from zero', () => {
    expect([toShekels(49n), toShekels(50n), toShekels(-150n), toShekels(0n)]).toEqual([0n, 1n, -2n, 0n]);
  });

  it('refuses a profile without a valid VAT number', () => {
    expect(() => buildPcn874({ ...fixture, dealer: '123' })).toThrow(RangeError);
  });
});

describe('vatDetailedAvailability (AC2)', () => {
  const ok = { country: 'IL', dealerType: 'LICENSED' as const, issuesHereThroughout: true };
  it('offers it to a licensed dealer or company issuing here, after the period ends', () => {
    expect(vatDetailedAvailability(ok, period, '2026-11-01')).toEqual({ ok: true });
    expect(vatDetailedAvailability({ ...ok, dealerType: 'COMPANY' }, period, '2026-11-01')).toEqual({ ok: true });
  });
  it.each([
    [{ ...ok, dealerType: 'EXEMPT' as const }, '2026-11-01', 'NOT_LICENSED_DEALER'],
    [{ ...ok, country: 'GB' }, '2026-11-01', 'NOT_LICENSED_DEALER'],
    [{ ...ok, issuesHereThroughout: false }, '2026-11-01', 'ISSUES_ELSEWHERE'],
    [ok, '2026-10-31', 'PERIOD_OPEN'],
  ])('refuses %o on %s: %s', (profile, today, reason) => {
    expect(vatDetailedAvailability(profile, period, today)).toEqual({ ok: false, reason });
  });
});

describe('MUT-2890: a supplier abroad', () => {
  const countries = (country: string | null) => new Map([...fixture.vendorRegistrations.keys()].map((id) => [id, country]));

  it('leaves the committed fixture byte for byte when every supplier is in Israel or has no country', () => {
    for (const country of ['IL', null]) expect(buildPcn874({ ...fixture, vendorCountries: countries(country) }).bytes).toEqual(new Uint8Array(readFileSync(FIXTURE)));
  });

  it('is never an input line, and its expenses are counted as left out', () => {
    const before = buildPcn874(fixture);
    const file = buildPcn874({ ...fixture, vendorCountries: countries('CY') });
    expect(linesOf(file.bytes).filter((l) => l.startsWith('T'))).toEqual([]);
    expect([file.inputs, file.excluded]).toEqual([0, before.excluded + before.inputs]);
  });
});
