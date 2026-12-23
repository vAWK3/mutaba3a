import { describe, expect, it } from 'vitest';
import { composeDocument, type ComposeLineInput } from '../../../../issuing/compose.js';
import type { IssuedDocType } from '../../../../issuing/types.js';
import type { IssuedPaymentLine } from '../../../../repositories/ports.js';
import { buildUniformFile, DocumentTooLargeError, type UniformFileDocument, type UniformFileInput } from '../export.js';
import { IL_PACK } from '../../index.js';

/** MUT-569: issued documents → INI.TXT + BKMVDATA.TXT (spec 1.31). AC2 (counts match) and AC3 (no documents) live here. */

const shekels = (n: number): bigint => BigInt(Math.round(n * 100));
let seq = 0;

function doc(docType: IssuedDocType, number: number, over: Partial<Omit<UniformFileDocument, 'lines'>> & { lines?: ComposeLineInput[]; pricesIncludeVat?: boolean; discount?: bigint } = {}): UniformFileDocument {
  const composed = composeDocument({ pack: IL_PACK,
    docType,
    currency: 'ILS',
    documentDate: over.documentDate ?? '2026-03-10',
    dealerType: 'COMPANY',
    documentDiscountMinor: over.discount ?? 0n,
    pricesIncludeVat: over.pricesIncludeVat ?? false,
    lines: over.lines ?? [{ description: 'ייעוץ', kind: 'SERVICE', quantityMilli: 2_000n, unitPriceMinor: shekels(500), discountMinor: 0n }],
  });
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    docType,
    number,
    documentDate: over.documentDate ?? '2026-03-10',
    issuedAt: over.issuedAt ?? new Date('2026-03-10T08:05:00Z'),
    subtotalMinor: composed.subtotalMinor,
    discountMinor: composed.discountMinor,
    netMinor: composed.netMinor,
    vatRateBasisPoints: composed.vatRateBasisPoints,
    vatMinor: composed.vatMinor,
    grossMinor: composed.grossMinor,
    customerId: over.customerId === undefined ? 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d' : over.customerId,
    customer: over.customer ?? { name: 'שירותי ענן בע"מ', taxId: '514713288', address: 'הרצל 5' },
    originalId: over.originalId ?? null,
    paymentDetails: over.paymentDetails ?? (docType === 'TAX_INVOICE_RECEIPT' || docType === 'RECEIPT' ? { method: 'BANK', reference: null, receivedOn: '2026-03-10' } : null),
    paymentLines: over.paymentLines ?? [],
    paymentId: null,
    lines: composed.lines.map((l) => ({
      index: l.index,
      description: l.description,
      kind: l.kind,
      quantityMilli: l.quantityMilli,
      unitPriceMinor: l.unitPriceMinor,
      discountMinor: l.discountMinor,
      netMinor: l.netMinor,
      pricesIncludeVat: l.pricesIncludeVat,
      vatRateBasisPoints: l.vatRateBasisPoints,
      vatMinor: l.vatMinor,
    })),
  };
}

const input = (documents: UniformFileDocument[], over: Partial<UniformFileInput> = {}): UniformFileInput => ({
  issuer: { vatId: '515151515', legalName: 'סטודיו לדוגמה בע״מ', address: 'יפו 1', city: 'ירושלים', dealerType: 'COMPANY' },
  documents,
  originals: new Map(),
  range: { from: '2026-01-01', to: '2026-12-31' },
  producedAt: new Date('2026-11-22T16:30:00Z'),
  primaryId: '123456789012345',
  software: { registrationNumber: '00000000', name: 'MTB3A', version: '1.0.0', houseVatId: '517108775', houseName: 'נאראבנד סטודיו בע"מ' },
  ...over,
});

const lines = (buf: Uint8Array) => Buffer.from(buf).toString('latin1').split('\r\n').filter((l) => l.length > 0);
const field = (line: string, start: number, width: number) => line.slice(start - 1, start - 1 + width);
const code = (line: string) => line.slice(0, 4);
/** The document records only (A100, C100/D110/D120, Z900): B110 and M100 come after the documents. */
const docRecords = (buf: Uint8Array) => lines(buf).filter((l) => code(l) !== 'B110' && code(l) !== 'M100');
const signed = (s: string) => BigInt(s);

describe('buildUniformFile', () => {
  it('AC3: a profile with no documents gives A100 + Z900 and an INI with no summary lines', () => {
    const file = buildUniformFile(input([]));
    const bkmv = lines(file.bkmv);
    expect(bkmv.map(code)).toEqual(['A100', 'Z900']);
    expect(field(bkmv[1]!, 46, 15)).toBe('000000000000002');
    const ini = lines(file.ini);
    expect(ini.map(code)).toEqual(['A000']);
    expect(field(ini[0]!, 10, 15)).toBe('000000000000002');
    expect(file.totalRecords).toBe(2);
  });

  it('ends every record with CRLF, at its spec width, in ISO-8859-8', () => {
    const file = buildUniformFile(input([doc('TAX_INVOICE', 1), doc('TAX_INVOICE_RECEIPT', 1), doc('RECEIPT', 1)]));
    const text = Buffer.from(file.bkmv).toString('latin1');
    expect(text.endsWith('\r\n')).toBe(true);
    const widths: Record<string, number> = { A100: 95, C100: 444, D110: 339, D120: 222, B110: 376, M100: 298, Z900: 110 };
    for (const l of lines(file.bkmv)) expect(l.length).toBe(widths[code(l)]);
    for (const l of lines(file.ini)) expect(l.length).toBe(code(l) === 'A000' ? 466 : 19);
    expect([...file.bkmv].every((b) => b === 0x0d || b === 0x0a || (b >= 0x20 && b < 0x7f) || (b >= 0xe0 && b <= 0xfa))).toBe(true);
  });

  it('MUT-1322 (ADR-705): a receipt with withholding: C100 1224 holds what was withheld, 1223 the gross, D120 the money then the withholding (MUT-2306)', () => {
    const receipt = doc('RECEIPT', 11, { lines: [line('תשלום', 1_000n, 10_000)] });
    const withheld = { ...receipt, withheldMinor: shekels(500), paymentLines: [{ index: 0, method: 'BANK' as const, amountMinor: shekels(9_500), receivedOn: '2026-03-10', reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, paymentId: null, chequeId: null }] };
    const bkmv = lines(buildUniformFile(input([withheld, doc('RECEIPT', 12)])).bkmv);
    const [c100, plain] = bkmv.filter((l) => code(l) === 'C100');
    expect(signed(field(c100!, 348, 15))).toBe(shekels(10_000));
    expect(signed(field(c100!, 363, 12))).toBe(shekels(500));
    expect(signed(field(plain!, 363, 12))).toBe(0n);
    // MUT-2306 (ADR-713): the money first, then the withholding as its own line, 1306 "other": the lines add up to 1223.
    const d120 = bkmv.filter((l) => code(l) === 'D120' && field(l, 26, 20).trim() === '11');
    expect(d120.map((l) => [Number(field(l, 46, 4)), field(l, 50, 1), signed(field(l, 104, 15))])).toEqual([
      [1, '4', shekels(9_500)],
      [2, '9', shekels(500)],
    ]);
    expect(d120.reduce((s, l) => s + signed(field(l, 104, 15)), 0n)).toBe(signed(field(c100!, 348, 15)));
    // A document with nothing withheld gets no withholding line.
    expect(bkmv.filter((l) => code(l) === 'D120' && field(l, 26, 20).trim() === '12').every((l) => field(l, 50, 1) !== '9')).toBe(true);
  });

  it('AC2: INI counts match BKMVDATA, record numbers run from 1, and the primary id is the same in three places', () => {
    const file = buildUniformFile(
      input([
        doc('TAX_INVOICE', 7, { lines: [line('א'), line('ב'), line('ג')] }),
        doc('TAX_INVOICE_RECEIPT', 3),
        doc('RECEIPT', 9, { customerId: null, customer: {} }),
      ]),
    );
    const bkmv = lines(file.bkmv);
    bkmv.forEach((l, i) => expect(Number(field(l, 5, 9))).toBe(i + 1));
    const ini = lines(file.ini);
    const summary = Object.fromEntries(ini.slice(1).map((l) => [code(l), Number(l.slice(4))]));
    const actual = bkmv.reduce<Record<string, number>>((acc, l) => ({ ...acc, [code(l)]: (acc[code(l)] ?? 0) + 1 }), {});
    expect(summary).toEqual({ B110: actual.B110, C100: actual.C100, D110: actual.D110, D120: actual.D120, M100: actual.M100 });
    expect(summary).toEqual({ B110: 2, C100: 3, D110: 4, D120: 2, M100: 4 });
    expect(Number(field(ini[0]!, 10, 15))).toBe(bkmv.length);
    expect(Number(field(bkmv.at(-1)!, 46, 15))).toBe(bkmv.length);
    expect(field(ini[0]!, 34, 15)).toBe('123456789012345');
    expect(field(bkmv[0]!, 23, 15)).toBe('123456789012345');
    expect(field(bkmv.at(-1)!, 23, 15)).toBe('123456789012345');
  });

  it('fills the INI header: constant, software, multi-year, no bookkeeping, range, Israel time, Hebrew, ISO-8859-8', () => {
    const a000 = lines(buildUniformFile(input([])).ini)[0]!;
    expect(field(a000, 25, 9)).toBe('515151515');
    expect(field(a000, 49, 8)).toBe('&OF1.31&');
    expect(field(a000, 65, 20).trim()).toBe('MTB3A');
    expect(field(a000, 105, 9)).toBe('517108775');
    expect(Buffer.from(field(a000, 114, 20).trim(), 'latin1')).toEqual(Buffer.from([0xf0, 0xe0, 0xf8, 0xe0, 0xe1, 0xf0, 0xe3, 0x20, 0xf1, 0xe8, 0xe5, 0xe3, 0xe9, 0xe5, 0x20, 0xe1, 0xf2, 0x22, 0xee]));
    expect(field(a000, 134, 1)).toBe('2');
    expect(field(a000, 135, 50).trim()).toBe('OPENFRMT\\51515151.26\\11221830');
    expect(field(a000, 185, 2)).toBe('00');
    expect(field(a000, 187, 9)).toBe('515151515');
    expect(field(a000, 367, 16)).toBe('2026010120261231');
    expect(field(a000, 383, 12)).toBe('202611221830');
    expect(field(a000, 395, 2)).toBe('01');
    expect(field(a000, 417, 3)).toBe('ILS');
  });

  it('names the folder OPENFRMT/<8 digits>.<YY>/<MMDDhhmm> in Israel time', () => {
    expect(buildUniformFile(input([])).folder).toBe('OPENFRMT/51515151.26/11221830');
  });

  it('a tax invoice with a document discount: lines add up to the header, the discount is negative', () => {
    const d = doc('TAX_INVOICE', 42, { discount: shekels(100), lines: [line('שעות', 10_000n, 300), line('נסיעה', 1_000n, 120, true)] });
    const [c100, ...d110] = docRecords(buildUniformFile(input([d])).bkmv).slice(1, -1);
    expect(field(c100!, 23, 3)).toBe('305');
    expect(field(c100!, 26, 20).trim()).toBe('42');
    const subtotal = signed(field(c100!, 288, 15));
    const discount = signed(field(c100!, 303, 15));
    const net = signed(field(c100!, 318, 15));
    const vat = signed(field(c100!, 333, 15));
    const gross = signed(field(c100!, 348, 15));
    expect(discount).toBeLessThan(0n);
    expect(subtotal + discount).toBe(net);
    expect(net + vat).toBe(gross);
    expect(d110.reduce((s, l) => s + signed(field(l, 271, 15)), 0n)).toBe(subtotal);
    for (const l of d110) {
      const qty = signed(field(l, 224, 17));
      const unit = signed(field(l, 241, 15));
      const lineDiscount = signed(field(l, 256, 15));
      expect(lineDiscount).toBeLessThanOrEqual(0n);
      expect((qty * unit + 5_000n) / 10_000n + lineDiscount).toBe(signed(field(l, 271, 15)));
    }
    expect(field(d110[0]!, 286, 4)).toBe('1800');
    expect(field(d110[1]!, 286, 4)).toBe('0000');
  });

  it('writes the issue time in Israel time, across daylight saving', () => {
    const summer = lines(buildUniformFile(input([doc('TAX_INVOICE', 1, { issuedAt: new Date('2026-07-01T21:30:00Z'), documentDate: '2026-07-02' })])).bkmv)[1]!;
    expect(field(summer, 46, 12)).toBe('202607020030');
    const winter = lines(buildUniformFile(input([doc('TAX_INVOICE', 1, { issuedAt: new Date('2026-01-15T21:30:00Z'), documentDate: '2026-01-15' })])).bkmv)[1]!;
    expect(field(winter, 46, 12)).toBe('202601152330');
  });

  it('a credit note names its tax invoice in D110 1256/1257 and keeps positive amounts', () => {
    const original = doc('TAX_INVOICE', 17);
    const credit = doc('CREDIT_NOTE', 2, { originalId: original.id });
    const out = lines(buildUniformFile(input([credit], { originals: new Map([[original.id, { docType: 'TAX_INVOICE', number: 17 }]]) })).bkmv);
    expect(field(out[1]!, 23, 3)).toBe('330');
    expect(signed(field(out[1]!, 348, 15))).toBeGreaterThan(0n);
    expect(field(out[2]!, 50, 3)).toBe('305');
    expect(field(out[2]!, 53, 20).trim()).toBe('17');
  });

  it('a receipt has a payment line and no item lines; with no customer it is a walk-in', () => {
    const out = lines(buildUniformFile(input([doc('RECEIPT', 5, { customerId: null, customer: {}, paymentDetails: { method: 'CASH', reference: null, receivedOn: '2026-03-09' } })])).bkmv);
    expect(out.map(code)).toEqual(['A100', 'C100', 'D120', 'B110', 'Z900']);
    expect(field(out[1]!, 375, 15).trim()).toBe('0');
    expect(Buffer.from(field(out[1]!, 58, 50).trim(), 'latin1')).toEqual(Buffer.from([0xec, 0xf7, 0xe5, 0xe7, 0x20, 0xee, 0xe6, 0xe3, 0xee, 0xef]));
    expect(field(out[2]!, 50, 1)).toBe('1');
    expect(field(out[2]!, 96, 8)).toBe('20260309');
    expect(signed(field(out[2]!, 104, 15))).toBe(signed(field(out[1]!, 348, 15)));
  });

  it('MUT-1443: a cheque receipt writes 1307 bank, 1308 branch, 1309 account, 1310 number and 1311 the cheque’s date', () => {
    const cheque = { number: '123', bankCode: '12', branch: '600', account: '987654321', maturityOn: '2026-05-15' };
    const out = lines(buildUniformFile(input([doc('RECEIPT', 6, { paymentDetails: { method: 'CHEQUE', reference: null, receivedOn: '2026-03-10', cheque } })])).bkmv);
    const d120 = out[2]!;
    expect(code(d120)).toBe('D120');
    expect(field(d120, 50, 1)).toBe('2');
    expect(field(d120, 51, 10)).toBe('0000000012');
    expect(field(d120, 61, 10)).toBe('0000000600');
    expect(field(d120, 71, 15)).toBe('000000987654321');
    expect(field(d120, 86, 10)).toBe('0000000123');
    expect(field(d120, 96, 8)).toBe('20260515');
    expect(d120.length).toBe(222);
  });

  it('MUT-1443: other methods leave 1307–1310 empty and 1311 the payment date', () => {
    const out = lines(buildUniformFile(input([doc('RECEIPT', 7, { paymentDetails: { method: 'BANK', reference: null, receivedOn: '2026-03-09' } })])).bkmv);
    expect(field(out[2]!, 51, 45)).toBe('0'.repeat(45));
    expect(field(out[2]!, 96, 8)).toBe('20260309');
  });

  it('an invoice-receipt has item lines and a bank-transfer payment line', () => {
    const out = lines(buildUniformFile(input([doc('TAX_INVOICE_RECEIPT', 8)])).bkmv);
    expect(out.map(code)).toEqual(['A100', 'C100', 'D110', 'D120', 'B110', 'M100', 'Z900']);
    expect(field(out[3]!, 50, 1)).toBe('4');
  });

  it('a payment request (MUT-662) is record type 300 with its lines', () => {
    const [c100, ...d110] = docRecords(buildUniformFile(input([doc('PAYMENT_REQUEST', 7)])).bkmv).slice(1, -1);
    expect(field(c100!, 23, 3)).toBe('300');
    expect(field(c100!, 26, 20).trim()).toBe('7');
    expect(d110.length).toBeGreaterThan(0);
    for (const l of d110) expect(field(l, 23, 3)).toBe('300');
  });

  it('writes the customer key, VAT number and an Arabic name in Hebrew letters', () => {
    const c100 = lines(buildUniformFile(input([doc('TAX_INVOICE', 1, { customer: { name: 'محمد', taxId: '039337766' } })])).bkmv)[1]!;
    expect(field(c100, 375, 15)).toBe('a1b2c3d4e5f64a7');
    expect(field(c100, 253, 9)).toBe('039337766');
    expect(Buffer.from(field(c100, 58, 4), 'latin1')).toEqual(Buffer.from([0xee, 0xe7, 0xee, 0xe3]));
  });

  it('MUT-1155: one B110 per customer key, named as on its latest document, the walk-in included', () => {
    const file = buildUniformFile(
      input([
        doc('TAX_INVOICE', 1, { documentDate: '2026-02-01', customer: { name: 'שם ישן', taxId: '514713288' } }),
        doc('TAX_INVOICE', 2, { documentDate: '2026-04-01', customer: { name: 'שירותי ענן בע"מ', taxId: '514713288', address: 'הרצל 5' } }),
        doc('RECEIPT', 1, { customerId: null, customer: {} }),
      ]),
    );
    const all = lines(file.bkmv);
    const b110 = all.filter((l) => code(l) === 'B110');
    const c100Keys = new Set(all.filter((l) => code(l) === 'C100').map((l) => field(l, 375, 15).trim()));
    expect(new Set(b110.map((l) => field(l, 23, 15).trim()))).toEqual(c100Keys);
    const named = b110.find((l) => field(l, 23, 15).trim() === 'a1b2c3d4e5f64a7')!;
    expect(Buffer.from(field(named, 38, 4), 'latin1')).toEqual(Buffer.from([0xf9, 0xe9, 0xf8, 0xe5]));
    expect(field(named, 14, 9)).toBe('515151515');
    expect(field(named, 88, 15).trim()).toBe('100');
    expect(field(named, 327, 9)).toBe('514713288');
    for (const l of b110) expect([field(l, 278, 15), field(l, 293, 15), field(l, 308, 15)]).toEqual(['+00000000000000', '+00000000000000', '+00000000000000']);
  });

  it('MUT-1155: one M100 per distinct line; every D110 1259 names one, sold goods go out and credited goods come in', () => {
    const goods = (description: string, quantityMilli: bigint): ComposeLineInput => ({ ...line(description, quantityMilli), kind: 'GOODS' });
    const original = doc('TAX_INVOICE', 1, { lines: [goods('כיסא', 3_000n), line('הרכבה'), line('הרכבה')] });
    const file = buildUniformFile(
      input([original, doc('TAX_INVOICE_RECEIPT', 1, { lines: [goods('כיסא', 2_500n)] }), doc('CREDIT_NOTE', 1, { originalId: original.id, lines: [goods('כיסא', 1_000n)] })], {
        originals: new Map([[original.id, { docType: 'TAX_INVOICE', number: 1 }]]),
      }),
    );
    const all = lines(file.bkmv);
    const m100 = all.filter((l) => code(l) === 'M100');
    expect(m100).toHaveLength(2);
    const skus = m100.map((l) => field(l, 63, 20).trim());
    expect(new Set(skus).size).toBe(2);
    for (const l of all.filter((r) => code(r) === 'D110')) expect(skus).toContain(field(l, 74, 20).trim());
    const chair = m100.find((l) => field(l, 63, 1) === 'G')!;
    expect(field(chair, 173, 20).trim()).not.toBe('');
    expect(signed(field(chair, 193, 12))).toBe(0n);
    expect(signed(field(chair, 205, 12))).toBe(100n);
    expect(signed(field(chair, 217, 12))).toBe(550n);
    const service = m100.find((l) => field(l, 63, 1) === 'S')!;
    expect([signed(field(service, 205, 12)), signed(field(service, 217, 12))]).toEqual([0n, 0n]);
  });

  it('MUT-1155: the same line text keeps the same SKU across exports', () => {
    const sku = (docs: UniformFileDocument[]) => lines(buildUniformFile(input(docs)).bkmv).find((l) => code(l) === 'M100')!.slice(62, 82);
    expect(sku([doc('TAX_INVOICE', 1)])).toBe(sku([doc('TAX_INVOICE', 9, { documentDate: '2026-06-01' })]));
  });

  it('totals each document type for the documents report', () => {
    const file = buildUniformFile(input([doc('TAX_INVOICE', 1), doc('TAX_INVOICE', 2), doc('RECEIPT', 1)]));
    expect(file.byType).toEqual([
      { docType: 'DELIVERY_NOTE', count: 0, grossMinor: 0n },
      { docType: 'PAYMENT_REQUEST', count: 0, grossMinor: 0n },
      { docType: 'TAX_INVOICE', count: 2, grossMinor: shekels(1180) * 2n },
      { docType: 'TAX_INVOICE_RECEIPT', count: 0, grossMinor: 0n },
      { docType: 'CREDIT_NOTE', count: 0, grossMinor: 0n },
      { docType: 'RECEIPT', count: 1, grossMinor: shekels(1000) },
    ]);
  });

  it('VAT-inclusive prices: every line still adds up to the agora (unit price rounded up, the rest a discount)', () => {
    const docs = [117, 203.81, 99.99, 1180, 0.01, 33.33].map((price, i) =>
      doc('TAX_INVOICE', i + 1, { pricesIncludeVat: true, lines: [line('a', 3_000n, price), line('b', 1_500n, price + 1), line('c', 7_000n, price)] }),
    );
    for (const l of lines(buildUniformFile(input(docs)).bkmv).filter((r) => code(r) === 'D110')) {
      const qty = signed(field(l, 224, 17));
      const unit = signed(field(l, 241, 15));
      const discount = signed(field(l, 256, 15));
      expect(discount).toBeLessThanOrEqual(0n);
      expect((qty * unit + 5_000n) / 10_000n + discount).toBe(signed(field(l, 271, 15)));
    }
  });

  it('a document too large for the file is named, not written wrong', () => {
    const huge = doc('TAX_INVOICE', 9);
    huge.grossMinor = 10n ** 15n;
    expect(() => buildUniformFile(input([huge]))).toThrow(DocumentTooLargeError);
    try {
      buildUniformFile(input([huge]));
    } catch (err) {
      expect(err).toMatchObject({ docType: 'TAX_INVOICE', number: 9 });
    }
  });
});

function line(description: string, quantityMilli = 1_000n, price = 100, vatExempt = false): ComposeLineInput {
  return { description, kind: 'SERVICE', quantityMilli, unitPriceMinor: shekels(price), discountMinor: 0n, vatExempt };
}

describe('MUT-1481 (L6): one D120 per payment line', () => {
  const pl = (index: number, over: Partial<IssuedPaymentLine>): IssuedPaymentLine => ({ index, method: 'CASH', amountMinor: 0n, receivedOn: '2026-03-10', reference: null, cheque: null, cardLast4: null, cardIssuer: null, tenderedMinor: null, paymentId: null, chequeId: null, ...over });

  it('a 6-cheque receipt: six D120, numbered 1–6, code 2, each its own cheque and amount; C100 is the document, unchanged', () => {
    const cheques = Array.from({ length: 6 }, (_, i) => pl(i, { method: 'CHEQUE', amountMinor: shekels(100), cheque: { number: String(1001 + i), bankCode: '12', branch: '600', account: '987654', maturityOn: `2026-0${4 + (i % 3)}-15` } }));
    const receipt = doc('RECEIPT', 9, { lines: [line('Payment', 1_000n, 600)], paymentDetails: { method: 'CHEQUE', reference: null, receivedOn: '2026-03-10', cheque: cheques[0]!.cheque! }, paymentLines: cheques });
    const out = docRecords(buildUniformFile(input([receipt])).bkmv);
    const d120 = out.filter((l) => code(l) === 'D120');
    expect(d120).toHaveLength(6);
    expect(d120.map((l) => field(l, 46, 4))).toEqual(['0001', '0002', '0003', '0004', '0005', '0006']);
    expect(d120.every((l) => field(l, 50, 1) === '2')).toBe(true);
    expect(d120.map((l) => field(l, 86, 10))).toEqual(['0000001001', '0000001002', '0000001003', '0000001004', '0000001005', '0000001006']);
    expect(d120.map((l) => signed(field(l, 104, 15)))).toEqual(Array(6).fill(10_000n));
    expect(field(d120[1]!, 96, 8)).toBe('20260515');
    // The header is the document's own total: the lines add up to it.
    const c100 = out.find((l) => code(l) === 'C100')!;
    expect(signed(field(c100, 348, 15))).toBe(60_000n);
  });

  it('a split cash + card invoice-receipt: codes 1 and 3, the card company (1313), its name (1314) and a regular deal (1315); change never written', () => {
    const issued = doc('TAX_INVOICE_RECEIPT', 10, { lines: [line('Work', 1_000n, 1000)] });
    const gross = issued.grossMinor;
    const split = { ...issued, paymentLines: [pl(0, { method: 'CASH', amountMinor: shekels(700), tenderedMinor: shekels(750) }), pl(1, { method: 'CARD', amountMinor: gross - shekels(700), cardLast4: '1234', cardIssuer: 'Isracard' })] };
    const out = docRecords(buildUniformFile(input([split])).bkmv);
    const d120 = out.filter((l) => code(l) === 'D120');
    expect(d120.map((l) => field(l, 50, 1))).toEqual(['1', '3']);
    expect(signed(field(d120[0]!, 104, 15))).toBe(70_000n);
    expect(signed(field(d120[1]!, 104, 15))).toBe(gross - 70_000n);
    expect(field(d120[1]!, 119, 1)).toBe('1');
    expect(Buffer.from(field(d120[1]!, 120, 20), 'latin1').toString('latin1').trim()).toBe('Isracard');
    expect(field(d120[1]!, 140, 1)).toBe('1');
    expect(field(d120[0]!, 119, 1)).toBe('0');
    // C100's total is the document's (VAT on the document, the lines only split how it was paid).
    expect(signed(field(out.find((l) => code(l) === 'C100')!, 348, 15))).toBe(gross);
  });

  it.each([['INSTALLMENTS', '2'], ['CREDIT', '3'], ['DEFERRED', '4'], ['OTHER', '5']] as const)('MUT-1273: a %s card deal writes 1315 = %s and debits the card account', (dealType, code1315) => {
    const issued = doc('TAX_INVOICE_RECEIPT', 10, { lines: [line('Work', 1_000n, 1000)] });
    const card = { ...issued, paymentDetails: { method: 'CARD' as const, reference: null, receivedOn: issued.documentDate, card: { dealType, acquirer: 'MAX' as const } }, paymentLines: [pl(0, { method: 'CARD', amountMinor: issued.grossMinor, cardIssuer: 'Max' })] };
    const file = buildUniformFile(input([card])).bkmv;
    const d120 = docRecords(file).find((l) => code(l) === 'D120')!;
    expect([field(d120, 119, 1), field(d120, 140, 1)]).toEqual(['6', code1315]);
    expect(Buffer.from(file as unknown as Uint8Array).toString('latin1')).toContain('CARDS');
  });

  it('OTHER is code 9', () => {
    const issued = doc('RECEIPT', 11, { lines: [line('Payment', 1_000n, 50)] });
    const other = { ...issued, paymentLines: [pl(0, { method: 'OTHER', amountMinor: issued.grossMinor, reference: 'Bit' })] };
    const d120 = docRecords(buildUniformFile(input([other])).bkmv).filter((l) => code(l) === 'D120');
    expect(field(d120[0]!, 50, 1)).toBe('9');
  });
});
