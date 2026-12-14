import { describe, expect, it } from 'vitest';
import { composeDocument } from '../../../../issuing/compose.js';
import { withIssuingCurrencies } from '../../../../issuing/foreign-currency.js';
import { canonicalRate } from '../../../../issuing/fx.js';
import { fxColumnsOf, lineBaseOf } from '../../../../issuing/legal-amounts.js';
import type { IssuedDocType } from '../../../../issuing/types.js';
import type { JsonObject } from '../../../../repositories/ports.js';
import { IL_PACK } from '../../index.js';
import { buildUniformFile, type UniformFileDocument, type UniformFileInput } from '../export.js';
import { LAYOUTS, type RecordCode } from '../layout.js';

/** MUT-1867 (MUT-667, ADR-544, T9): the uniform file in shekels for documents in a foreign currency, and export. */

const PACK = withIssuingCurrencies(IL_PACK, true);
let seq = 0;

function doc(docType: IssuedDocType, number: number, over: { currency?: string; rate?: string; unitPriceMinor?: bigint; zeroRated?: boolean; customer?: JsonObject } = {}): UniformFileDocument {
  const currency = over.currency ?? 'USD';
  const composed = composeDocument({
    pack: PACK,
    docType,
    currency,
    documentDate: '2026-11-05',
    dealerType: 'COMPANY',
    documentDiscountMinor: 0n,
    pricesIncludeVat: false,
    ...(over.zeroRated ? { zeroRated: true } : {}),
    fx: currency === 'ILS' ? null : { baseCurrency: 'ILS', rate: canonicalRate(over.rate ?? '3.7'), rateDate: '2026-11-04', source: 'BOI', proposed: null },
    lines: [{ description: 'Development', kind: 'SERVICE', quantityMilli: 3_000n, unitPriceMinor: over.unitPriceMinor ?? 33_333n, discountMinor: 0n }],
  });
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    docType,
    number,
    documentDate: '2026-11-05',
    issuedAt: new Date('2026-11-05T08:05:00Z'),
    currency,
    subtotalMinor: composed.subtotalMinor,
    discountMinor: composed.discountMinor,
    netMinor: composed.netMinor,
    vatRateBasisPoints: composed.vatRateBasisPoints,
    vatMinor: composed.vatMinor,
    grossMinor: composed.grossMinor,
    ...fxColumnsOf(composed, over.zeroRated ? 'ZERO_RATED_EXPORT' : null),
    customerId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    customer: over.customer ?? { name: 'Levant Design Ltd.', taxId: '516123452' },
    originalId: null,
    paymentDetails: docType === 'RECEIPT' || docType === 'TAX_INVOICE_RECEIPT' ? { method: 'BANK', reference: null, receivedOn: '2026-11-05' } : null,
    paymentLines: [],
    paymentId: null,
    lines: composed.lines.map((l, i) => ({ index: l.index, description: l.description, kind: l.kind, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, netMinor: l.netMinor, pricesIncludeVat: l.pricesIncludeVat, vatRateBasisPoints: l.vatRateBasisPoints, vatMinor: l.vatMinor, netBaseMinor: lineBaseOf(composed, i) })),
  };
}

const input = (documents: UniformFileDocument[]): UniformFileInput => ({
  issuer: { vatId: '515151515', legalName: 'סטודיו לדוגמה בע״מ', address: 'יפו 1', city: 'ירושלים', dealerType: 'COMPANY' },
  documents,
  originals: new Map(),
  range: { from: '2026-01-01', to: '2026-12-31' },
  producedAt: new Date('2026-11-22T16:30:00Z'),
  primaryId: '123456789012345',
  software: { registrationNumber: '00000000', name: 'MTB3A', version: '1.0.0', houseVatId: '517108775', houseName: 'נאראבנד סטודיו בע"מ' },
});

const records = (buf: Uint8Array) => Buffer.from(buf).toString('latin1').split('\r\n').filter((l) => l.length > 0);
/** A field's text, located by the layout itself. */
function value(line: string, code: RecordCode, field: number): string {
  let start = 0;
  for (const spec of LAYOUTS[code]) {
    if (spec.field === field) return line.slice(start, start + spec.width).trim();
    start += spec.width;
  }
  throw new Error(`no field ${field} in ${code}`);
}
const amount = (text: string) => BigInt(text.replace(/^\+/, ''));

describe('uniform file in shekels (MUT-1867)', () => {
  it('C100 takes the shekel figures, with the document\'s own total and currency in 1217/1218', () => {
    const d = doc('TAX_INVOICE', 1); // 3 × $333.33 = $999.99 at 3.7 = ₪3,699.96; VAT ₪665.99 (665.99280)
    const file = buildUniformFile(input([d]));
    const c100 = records(file.bkmv).find((l) => l.startsWith('C100'))!;
    expect(amount(value(c100, 'C100', 1221))).toBe(369_996n);
    expect(amount(value(c100, 'C100', 1222))).toBe(66_599n);
    expect(amount(value(c100, 'C100', 1223))).toBe(436_595n);
    expect(amount(value(c100, 'C100', 1217))).toBe(d.grossMinor);
    expect(value(c100, 'C100', 1218)).toBe('USD');
    const d110 = records(file.bkmv).find((l) => l.startsWith('D110'))!;
    expect(amount(value(d110, 'D110', 1267))).toBe(369_996n);
    // quantity × unit price never falls below the line's net (the spare agora goes to the discount).
    expect(amount(value(d110, 'D110', 1265)) * 3n).toBeGreaterThanOrEqual(369_996n);
  });

  it('a zero-rated export to a client abroad: 0% lines and the client\'s country', () => {
    const file = buildUniformFile(input([doc('TAX_INVOICE', 2, { zeroRated: true, customer: { name: 'Acme GmbH', taxId: 'DE811569869', country: 'DE' } })]));
    const c100 = records(file.bkmv).find((l) => l.startsWith('C100'))!;
    expect(amount(value(c100, 'C100', 1222))).toBe(0n);
    expect(value(c100, 'C100', 1213)).toBe('DE');
    expect(value(c100, 'C100', 1212)).not.toBe('');
    const d110 = records(file.bkmv).find((l) => l.startsWith('D110'))!;
    expect(Number(value(d110, 'D110', 1268))).toBe(0);
  });

  it('a JOD receipt: the payment line in shekels, the JOD total at two decimals', () => {
    const file = buildUniformFile(input([doc('RECEIPT', 3, { currency: 'JOD', rate: '5.1234', unitPriceMinor: 100_500n })]));
    const c100 = records(file.bkmv).find((l) => l.startsWith('C100'))!;
    const d120 = records(file.bkmv).find((l) => l.startsWith('D120'))!;
    // 3 × 100.500 = 301.500 JOD × 5.1234 = ₪1,544.71 (1544.7051).
    expect(amount(value(c100, 'C100', 1223))).toBe(154_471n);
    expect(amount(value(d120, 'D120', 1312))).toBe(154_471n);
    expect(amount(value(c100, 'C100', 1217))).toBe(30_150n);
    expect(value(c100, 'C100', 1218)).toBe('JOD');
  });

  it('an ILS document is written exactly as before', () => {
    const ils = doc('TAX_INVOICE', 4, { currency: 'ILS' });
    const before = { ...ils, lines: ils.lines.map((l) => ({ ...l })) } as Record<string, unknown> & UniformFileDocument;
    for (const key of ['currency', 'baseCurrency', 'fxRate', 'netBaseMinor', 'vatBaseMinor', 'grossBaseMinor']) delete before[key];
    for (const l of before.lines as unknown as Array<Record<string, unknown>>) delete l['netBaseMinor'];
    expect(Buffer.from(buildUniformFile(input([ils])).bkmv).toString('latin1')).toBe(Buffer.from(buildUniformFile(input([before])).bkmv).toString('latin1'));
  });
});

describe('C100 carries no allocation number (MUT-1925, spec 1.31)', () => {
  const withNumber = (d: UniformFileDocument, allocationNumber: string | null): UniformFileDocument => ({ ...d, allocationNumber }) as UniformFileDocument;
  const c100Of = (d: UniformFileDocument) => records(buildUniformFile(input([d])).bkmv).find((l) => l.startsWith('C100'))!;

  it.each([
    ['ILS tax invoice', 'TAX_INVOICE', 'ILS'],
    ['USD tax invoice', 'TAX_INVOICE', 'USD'],
    ['ILS invoice-receipt', 'TAX_INVOICE_RECEIPT', 'ILS'],
    ['USD invoice-receipt', 'TAX_INVOICE_RECEIPT', 'USD'],
  ] as const)('%s: the number never reaches C100', (_name, docType, currency) => {
    const base = doc(docType, 7, { currency });
    const plain = c100Of(withNumber(base, null));
    const numbered = c100Of(withNumber(base, '123456789'));
    expect(numbered).toBe(plain);
    for (const field of [1233, 1234, 1235]) expect(value(numbered, 'C100', field).replace(/^0+$/, '')).toBe('');
    expect(numbered).not.toContain('123456789');
  });
});
