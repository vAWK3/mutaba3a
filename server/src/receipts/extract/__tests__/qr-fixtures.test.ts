import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { readQrFields } from '../qr.js';
import { NOT_E_INVOICE, QR_FIXTURES } from './qr-fixtures.js';
import { receipt } from './fixtures.js';

/** MUT-490 AC1, AC2, AC3, AC6: the fixture set of e-invoice QR receipts. */
describe('e-invoice QR fixtures (MUT-490)', () => {
  it('the set holds at least five receipts', () => {
    expect(QR_FIXTURES.length).toBeGreaterThanOrEqual(5);
  });

  it.each(QR_FIXTURES.map((f) => [f.name, f] as const))('%s: every expected field reads with source qr and confidence 1', (_name, fixture) => {
    const read = readQrFields([fixture.payload]) as Record<string, { value: unknown; source: string; confidence: number }>;
    for (const [field, value] of Object.entries(fixture.expected)) expect(read[field]).toEqual({ value, source: 'qr', confidence: 1 });
    expect(Object.keys(read).sort()).toEqual(Object.keys(fixture.expected).sort());
  });

  it.each(QR_FIXTURES.map((f) => [f.name, f] as const))('%s: the QR wins over a disagreeing OCR reading of the same field', (_name, fixture) => {
    const lines = receipt(['Wrong Vendor Name', 'VAT 111111111', 'Date 01/01/2020', 'TOTAL 99.99']);
    const suggestion = extractReceipt({ lines, qr: [fixture.payload] }, { readerVersion: 'test-reader' }) as unknown as Record<string, { value: unknown; source: string }>;
    for (const [field, value] of Object.entries(fixture.expected)) expect(suggestion[field]).toMatchObject({ value, source: 'qr' });
  });

  it.each(NOT_E_INVOICE.map((p) => [p.slice(0, 24), p] as const))('ignores %s, OCR fields still fill', (_label, payload) => {
    expect(readQrFields([payload])).toEqual({});
    const suggestion = extractReceipt({ lines: receipt(['Test Shop', 'TOTAL 15.000 JOD']), qr: [payload] }, { readerVersion: 'test-reader' });
    expect(suggestion.totalMinor?.source).toBe('ocr');
  });
});
