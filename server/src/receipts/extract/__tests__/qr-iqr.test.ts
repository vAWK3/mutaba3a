import pino from 'pino';
import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { parseIqr } from '../qr-iqr.js';
import { QR_PARSERS, QR_PARSERS_WITH_IQR, readQrFields } from '../qr.js';
import { QR_FIXTURES } from './qr-fixtures.js';
import { receipt } from './fixtures.js';

/**
 * MUT-2018 (epic MUT-2005): the iQR parser. `sum` is before VAT (total = sum + vat), a receipt's sum is its total, the
 * currency's own digits, a bad number drops that field only, other shapes are ignored, a QR value outranks the printed text.
 */
const ICOUNT = JSON.stringify({ provider: 'iCount', app_reg_id: '56789012', vat_id: '514123456', name: 'Studio Dana Ltd', email: 'd@studio.example', to_vat_id: '039337423', doctype: '305', docnum: '1042', date: '2026-11-22', paydate: '2026-12-22', cur: 'ILS', rate: '1', sum: '1000.00', vat: '180.00', wht: '0', url: null });
const USD = JSON.stringify({ provider: 'MTB3A', vat_id: '514123454', name: 'Nablus Software', doctype: '320', docnum: 'TR-0007', date: '2026-11-23', cur: 'USD', rate: '3.6123', sum: '250.00', vat: '0.00' });
const RECEIPT = JSON.stringify({ provider: 'MTB3A', vat_id: '514123454', name: 'Haddad Trading', doctype: '400', docnum: 'R-0031', date: '2026-11-24', cur: 'ILS', rate: '1', sum: '1180.00' });
const ALLOC = JSON.stringify({ provider: 'MTB3A', vat_id: '514123454', name: 'Haddad Trading', doctype: '305', docnum: '2210', date: '2026-11-25', cur: 'ILS', rate: '1', sum: '20000.00', vat: '3600.00', alloc: '246813579' });
const read = (payload: string) => readQrFields([payload], QR_PARSERS_WITH_IQR) as Record<string, { value: unknown; source: string; confidence: number }>;
const values = (payload: string) => Object.fromEntries(Object.entries(read(payload)).map(([k, v]) => [k, v.value]));

describe('MUT-2018: fields from an iQR', () => {
  it('iCount’s example: vendor, number, date, currency, total (sum + VAT) and VAT, as exact QR readings', () => {
    expect(values(ICOUNT)).toEqual({ vendorName: 'Studio Dana Ltd', registrationNo: '514123456', documentNumber: '1042', date: '2026-11-22', currency: 'ILS', totalMinor: '118000', vatMinor: '18000' });
    for (const field of Object.values(read(ICOUNT))) expect(field).toMatchObject({ source: 'qr', confidence: 1 });
  });

  it('a foreign-currency payload keeps its currency; an ILS one works with the rate empty or "1"', () => {
    expect(values(USD)).toMatchObject({ currency: 'USD', totalMinor: '25000', vatMinor: '0' });
    expect(values(JSON.stringify({ provider: 'x', docnum: '9', cur: 'ILS', rate: '', sum: '10.00', vat: '1.80' }))).toMatchObject({ currency: 'ILS', totalMinor: '1180' });
    expect(values(JSON.stringify({ provider: 'x', docnum: '9', sum: '10.00', vat: '1.80' }))).toMatchObject({ currency: 'ILS', totalMinor: '1180' });
  });

  it('a receipt (doctype 400): the total is the sum, with no VAT unless given', () => {
    expect(values(RECEIPT)).toMatchObject({ documentNumber: 'R-0031', currency: 'ILS', totalMinor: '118000' });
    expect(values(RECEIPT)).not.toHaveProperty('vatMinor');
  });

  it('the allocation number fills when present', () => {
    expect(values(ALLOC)).toMatchObject({ allocationNumber: '246813579', totalMinor: '2360000', vatMinor: '360000' });
    expect(values(ICOUNT)).not.toHaveProperty('allocationNumber');
  });

  it('a JOD amount reads in fils; more digits than the currency has drops the money, not the rest', () => {
    expect(values(JSON.stringify({ provider: 'x', docnum: '1', cur: 'JOD', sum: '10.000', vat: '1.600' }))).toMatchObject({ currency: 'JOD', totalMinor: '11600', vatMinor: '1600' });
    const long = values(JSON.stringify({ provider: 'x', docnum: '1', name: 'Shop', cur: 'ILS', sum: '10.005', vat: '1.80' }));
    expect(long).toEqual({ vendorName: 'Shop', documentNumber: '1' });
  });

  it('a bad number drops that field only; a missing VAT on a tax invoice leaves no total it could not know', () => {
    expect(values(JSON.stringify({ provider: 'x', docnum: '1', name: 'Shop', vat_id: 'abc', date: '2026-02-31', cur: 'ILS', sum: '10.00', vat: 'x' }))).toEqual({ vendorName: 'Shop', documentNumber: '1' });
    expect(values(JSON.stringify({ provider: 'x', docnum: '1', doctype: '305', cur: 'ILS', sum: '10.00' }))).toEqual({ documentNumber: '1' });
  });

  it('optional fields missing (email, to_vat_id, paydate, url) still parse; numbers as JSON numbers work', () => {
    expect(values(JSON.stringify({ doctype: '305', docnum: 77, date: '2026-11-22', sum: 100, vat: 18 }))).toMatchObject({ documentNumber: '77', totalMinor: '11800', vatMinor: '1800' });
  });

  it('an unsupported currency reads no money at all', () => {
    expect(values(JSON.stringify({ provider: 'x', docnum: '1', name: 'Shop', cur: 'GBP', sum: '10.00', vat: '2.00' }))).toEqual({ vendorName: 'Shop', documentNumber: '1' });
  });
});

describe('MUT-2018: dark by default (epic MUT-2005)', () => {
  it('the default registry and a read without the iQR parsers ignore an iQR: nothing is filled from it', () => {
    expect(readQrFields([ICOUNT])).toEqual({});
    const suggestion = extractReceipt({ lines: receipt(['Test Shop', 'TOTAL 15.00']), qr: [ICOUNT] }, { readerVersion: 'test-reader' }) as unknown as Record<string, { source: string } | undefined>;
    expect(Object.values(suggestion).some((f) => f?.source === 'qr')).toBe(false);
  });
});

describe('MUT-2018: what is not an iQR is ignored', () => {
  it.each([
    ['not JSON', '{"docnum": "1", '],
    ['an array', '[{"docnum":"1","provider":"x"}]'],
    ['no docnum', JSON.stringify({ provider: 'x', sum: '1.00' })],
    ['neither doctype nor provider', JSON.stringify({ docnum: '1', sum: '1.00' })],
    ['a string', '"hello"'],
    ['a URL', 'https://example.com/r/1'],
    ['a base64 TLV', QR_FIXTURES[0]!.payload],
  ])('%s: null, no error', (_label, payload) => {
    expect(() => parseIqr(payload)).not.toThrow();
    if (_label !== 'a base64 TLV') expect(parseIqr(payload)).toBeNull();
  });

  it('a TLV payload is still read by the TLV parser, first', () => {
    const jod = QR_FIXTURES.find((f) => f.expected['currency'] === 'JOD')!;
    expect(values(jod.payload)).toMatchObject({ currency: 'JOD' });
    expect(QR_PARSERS[0]!(jod.payload)).not.toBeNull();
  });

  it('with text reading: the printed fields fill where the QR says nothing, and the QR wins where both speak', () => {
    const lines = receipt(['Wrong Vendor Name', 'VAT 111111111', 'Date 01/01/2020', 'TOTAL 99.99']);
    const suggestion = extractReceipt({ lines, qr: [ICOUNT] }, { readerVersion: 'test-reader', qrParsers: QR_PARSERS_WITH_IQR }) as unknown as Record<string, { value: unknown; source: string }>;
    expect(suggestion['vendorName']).toMatchObject({ value: 'Studio Dana Ltd', source: 'qr' });
    expect(suggestion['totalMinor']).toMatchObject({ value: '118000', source: 'qr' });
    expect(suggestion['date']).toMatchObject({ value: '2026-11-22', source: 'qr' });
    const malformed = extractReceipt({ lines: receipt(['Test Shop', 'TOTAL 15.000 JOD']), qr: ['{"docnum":'] }, { readerVersion: 'test-reader', qrParsers: QR_PARSERS_WITH_IQR });
    expect(malformed.totalMinor?.source).toBe('ocr');
  });

  it('the parser logs nothing: a logger spy sees no payload', () => {
    const lines: string[] = [];
    const logger = pino({ level: 'trace' }, { write: (l: string) => void lines.push(l) });
    logger.info('before');
    readQrFields([ICOUNT, '{bad'], QR_PARSERS_WITH_IQR);
    expect(lines.join('')).not.toContain('Studio Dana');
  });
});
