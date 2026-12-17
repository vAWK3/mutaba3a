import { describe, expect, it } from 'vitest';
import { composeDocument, type ComposeLineInput } from '../../../../issuing/compose.js';
import { buildJournal } from '../journal.js';
import { buildUniformFile, inShekels, type UniformFileDocument, type UniformFileInput } from '../export.js';
import { IL_PACK } from '../../index.js';

/**
 * MUT-2143 (ADR-639): a delivery note in the uniform file is C100 code 200 and its D110 lines, every amount zero ("delivery
 * notes and return notes are managed in the software but carry no amounts", the Tax Authority's 1.31 outputs), whatever
 * prices it printed. Its unit goes in D110 1263. It never reaches the journal and moves no stock in M100.
 */
let seq = 0;
function note(number: number, lines: ComposeLineInput[]): UniformFileDocument {
  const composed = composeDocument({ pack: IL_PACK, docType: 'DELIVERY_NOTE', currency: 'ILS', documentDate: '2026-12-16', dealerType: 'LICENSED', documentDiscountMinor: 0n, pricesIncludeVat: false, lines });
  seq += 1;
  return {
    id: `00000000-0000-4000-8000-${String(seq).padStart(12, '0')}`,
    docType: 'DELIVERY_NOTE',
    number,
    documentDate: '2026-12-16',
    issuedAt: new Date('2026-12-16T03:40:00Z'),
    subtotalMinor: composed.subtotalMinor,
    discountMinor: composed.discountMinor,
    netMinor: composed.netMinor,
    vatRateBasisPoints: composed.vatRateBasisPoints,
    vatMinor: composed.vatMinor,
    grossMinor: composed.grossMinor,
    customerId: 'a1b2c3d4-e5f6-4a7b-8c9d-0e1f2a3b4c5d',
    customer: { name: 'ملحمة الأخوين', address: 'הרצל 5' },
    originalId: null,
    paymentDetails: null,
    paymentLines: [],
    paymentId: null,
    lines: composed.lines.map((l) => ({ index: l.index, description: l.description, kind: l.kind, quantityMilli: l.quantityMilli, unitPriceMinor: l.unitPriceMinor, discountMinor: l.discountMinor, netMinor: l.netMinor, pricesIncludeVat: l.pricesIncludeVat, vatRateBasisPoints: l.vatRateBasisPoints, vatMinor: l.vatMinor, unit: l.unit ?? null })),
  };
}

const input = (documents: UniformFileDocument[], over: Partial<UniformFileInput> = {}): UniformFileInput => ({
  issuer: { vatId: '515151515', legalName: 'משק לדוגמה', address: 'יפו 1', city: 'ירושלים', dealerType: 'LICENSED' },
  documents,
  originals: new Map(),
  range: { from: '2026-01-01', to: '2026-12-31' },
  producedAt: new Date('2026-12-17T16:30:00Z'),
  primaryId: '123456789012345',
  software: { registrationNumber: '00000000', name: 'MTB3A', version: '1.0.0', houseVatId: '517108775', houseName: 'נאראבנד סטודיו בע"מ' },
  ...over,
});

const records = (buf: Uint8Array) => Buffer.from(buf).toString('latin1').split('\r\n').filter((l) => l.length > 0);
const field = (line: string, start: number, width: number) => line.slice(start - 1, start - 1 + width);
const code = (line: string) => line.slice(0, 4);
const head = (n: bigint) => ({ description: 'كبش عواسي', kind: 'GOODS' as const, quantityMilli: n, unitPriceMinor: 0n, discountMinor: 0n, unit: 'ראש' });

describe('a delivery note in the uniform file (MUT-2143)', () => {
  it('is C100 200 with zero amounts and one D110 per line, quantity kept, every money field zero', () => {
    const file = buildUniformFile(input([note(7, [head(12_000n), { description: 'מספוא', kind: 'GOODS', quantityMilli: 486_500n, unitPriceMinor: 0n, discountMinor: 0n, unit: 'ק"ג' }])]));
    const out = records(file.bkmv);
    const c100 = out.find((l) => code(l) === 'C100')!;
    expect(field(c100, 23, 3)).toBe('200');
    expect(field(c100, 26, 20).trim()).toBe('7');
    for (const start of [288, 303, 318, 333, 348]) expect(BigInt(field(c100, start, 15))).toBe(0n);
    const d110 = out.filter((l) => code(l) === 'D110');
    expect(d110).toHaveLength(2);
    expect(d110.map((l) => field(l, 23, 3))).toEqual(['200', '200']);
    expect(BigInt(field(d110[0]!, 224, 17))).toBe(120_000n);
    expect(BigInt(field(d110[1]!, 224, 17))).toBe(4_865n * 1_000n);
    for (const l of d110) for (const start of [241, 256, 271]) expect(BigInt(field(l, start, 15))).toBe(0n);
    expect(out.some((l) => code(l) === 'D120')).toBe(false);
    expect(file.byType.find((t) => t.docType === 'DELIVERY_NOTE')).toEqual({ docType: 'DELIVERY_NOTE', count: 1, grossMinor: 0n });
    // §2.6 b: 200 is listed first, by code.
    expect(file.byType[0]!.docType).toBe('DELIVERY_NOTE');
  });

  it('writes zero amounts even when the note printed prices', () => {
    const priced = note(8, [{ ...head(2_000n), unitPriceMinor: 120_000n }]);
    expect(priced.grossMinor).toBe(240_000n);
    const out = records(buildUniformFile(input([priced])).bkmv);
    const c100 = out.find((l) => code(l) === 'C100')!;
    expect(BigInt(field(c100, 348, 15))).toBe(0n);
    const d110 = out.find((l) => code(l) === 'D110')!;
    expect(BigInt(field(d110, 241, 15))).toBe(0n);
    expect(inShekels(priced)).toMatchObject({ grossMinor: 0n, netMinor: 0n, vatMinor: 0n });
  });

  it('names the unit typed in D110 1263 (Hebrew kept), and יחידה when none', () => {
    const out = records(buildUniformFile(input([note(9, [head(1_000n), { description: 'خروف', kind: 'GOODS', quantityMilli: 1_000n, unitPriceMinor: 0n, discountMinor: 0n }])])).bkmv);
    const d110 = out.filter((l) => code(l) === 'D110');
    expect(Buffer.from(field(d110[0]!, 204, 20).trim(), 'latin1').toString('hex')).toBe(Buffer.from([0xf8, 0xe0, 0xf9]).toString('hex'));
    expect(Buffer.from(field(d110[1]!, 204, 20).trim(), 'latin1')).toEqual(Buffer.from([0xe9, 0xe7, 0xe9, 0xe3, 0xe4]));
  });

  it('moves no stock in M100 and never reaches the journal', () => {
    const d = note(10, [head(5_000n)]);
    const out = records(buildUniformFile(input([d])).bkmv);
    const m100 = out.filter((l) => code(l) === 'M100');
    expect(m100).toHaveLength(1);
    expect([BigInt(field(m100[0]!, 205, 12)), BigInt(field(m100[0]!, 217, 12))]).toEqual([0n, 0n]);
    const journal = buildJournal({ dealerType: 'LICENSED', documents: [inShekels(d)], expenses: [], categories: new Map(), originals: new Map(), settled: new Set(), refunds: new Map() });
    expect(journal.entries).toEqual([]);
  });
});
