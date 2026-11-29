import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { parseTlvQr } from '../qr-tlv.js';
import { QR_PARSERS, readQrFields } from '../qr.js';
import { receipt } from './fixtures.js';

/** MUT-490: the ZATCA (Saudi) and JoFotara (Jordan) e-invoice QR: a base64 TLV of seller, VAT no., time, total and VAT. */

const READER = 'test-reader';
const SELLER = 'شركة الاختبار';
const VAT_NO = '300123456700003';

function tlv(tag: number, value: string | Buffer): Buffer {
  const bytes = Buffer.isBuffer(value) ? value : Buffer.from(value, 'utf8');
  return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
}

function encode(...parts: Buffer[]): string {
  return Buffer.concat(parts).toString('base64');
}

function invoiceQr(total: string, vat: string, timestamp = '2026-11-20T10:30:00Z', seller = SELLER): string {
  return encode(tlv(1, seller), tlv(2, VAT_NO), tlv(3, timestamp), tlv(4, total), tlv(5, vat));
}

describe('parseTlvQr', () => {
  it('reads a three-decimal JOD invoice exactly: vendor, VAT no., date, total and VAT in fils', () => {
    expect(parseTlvQr(invoiceQr('15.000', '1.500'))).toEqual({
      vendorName: SELLER,
      registrationNo: VAT_NO,
      date: '2026-11-20',
      currency: 'JOD',
      totalMinor: '15000',
      vatMinor: '1500',
    });
  });

  it('reads a two-decimal invoice without money: its currency is not one the API takes (SAR)', () => {
    expect(parseTlvQr(invoiceQr('115.00', '15.00'))).toEqual({ vendorName: SELLER, registrationNo: VAT_NO, date: '2026-11-20' });
  });

  it('drops the money when the total and the VAT print different decimal counts', () => {
    expect(parseTlvQr(invoiceQr('15.000', '1.50'))).toEqual({ vendorName: SELLER, registrationNo: VAT_NO, date: '2026-11-20' });
  });

  it('ignores the Phase 2 tags (hash, signature, key) that follow, including long-form lengths', () => {
    const longKey = Buffer.alloc(200, 7);
    const phase2 = Buffer.concat([Buffer.from([8, 0x81, 200]), longKey]);
    const payload = encode(tlv(1, SELLER), tlv(2, VAT_NO), tlv(3, '2026-11-20T10:30:00Z'), tlv(4, '15.000'), tlv(5, '1.500'), phase2);
    expect(parseTlvQr(payload)?.totalMinor).toBe('15000');
  });

  it('leaves the date out when the timestamp is not a real calendar day', () => {
    expect(parseTlvQr(invoiceQr('15.000', '1.500', '2026-02-31T10:00:00Z'))?.date).toBeUndefined();
  });

  it('is null for a payload that is not base64 TLV, so OCR fields still fill', () => {
    expect(parseTlvQr('IL:304512876')).toBeNull();
    expect(parseTlvQr('https://example.com/receipt?id=1')).toBeNull();
    expect(parseTlvQr('not base64 at all!')).toBeNull();
  });

  it('is null when a required tag is missing or a length runs past the end', () => {
    expect(parseTlvQr(encode(tlv(1, SELLER), tlv(2, VAT_NO), tlv(3, '2026-11-20T10:30:00Z'), tlv(4, '15.000')))).toBeNull();
    expect(parseTlvQr(Buffer.from([1, 40, 0x41]).toString('base64'))).toBeNull();
  });

  it('is null for a payload that is not a tax-invoice shape (a plain base64 of text)', () => {
    expect(parseTlvQr(Buffer.from('hello world').toString('base64'))).toBeNull();
  });
});

describe('the TLV parser in the QR registry', () => {
  it('is registered, so the reader reads QR payloads with it', () => {
    expect(QR_PARSERS.length).toBeGreaterThan(0);
    expect(readQrFields([invoiceQr('15.000', '1.500')]).totalMinor).toEqual({ value: '15000', source: 'qr', confidence: 1 });
  });
});

describe('a receipt with a QR code (MUT-490 precedence)', () => {
  const read = (lines: ReturnType<typeof receipt>, qr: string[]) => extractReceipt({ lines, qr }, { readerVersion: READER });

  it('takes the exact QR total when the OCR total disagrees, and the QR currency with it', () => {
    const suggestion = read(receipt(['Test Shop', 'TOTAL 99.000 JOD']), [invoiceQr('15.000', '1.500')]);
    expect(suggestion.totalMinor).toEqual({ value: '15000', source: 'qr', confidence: 1 });
    expect(suggestion.currency).toEqual({ value: 'JOD', source: 'qr', confidence: 1 });
  });

  it('replaces the OCR money group whole: an OCR currency and VAT rate from another reading do not stay beside the QR total', () => {
    const suggestion = read(receipt(['Test Shop', 'TOTAL $ 12.00', 'VAT 15%']), [invoiceQr('15.000', '1.500')]);
    expect(suggestion.currency?.value).toBe('JOD');
    expect(suggestion.vatRateBasisPoints).toBeUndefined();
  });

  it('takes the QR vendor and VAT no. over the OCR ones', () => {
    const suggestion = read(receipt(['Wrong Name Store', 'VAT 999999999', 'TOTAL 15.000 JOD']), [invoiceQr('15.000', '1.500')]);
    expect(suggestion.vendorName?.value).toBe(SELLER);
    expect(suggestion.registrationNo?.value).toBe(VAT_NO);
  });

  it('keeps the OCR fields when the QR is malformed or not an e-invoice', () => {
    const suggestion = read(receipt(['Test Shop', 'TOTAL 15.000 JOD']), ['IL:304512876', 'garbage!']);
    expect(suggestion.totalMinor).toEqual({ value: '15000', source: 'ocr', confidence: expect.any(Number) });
    expect(suggestion.currency?.value).toBe('JOD');
  });

  it('keeps OCR money when the QR carries no money (a two-decimal SAR invoice)', () => {
    const suggestion = read(receipt(['Test Shop', 'TOTAL 15.000 JOD']), [invoiceQr('115.00', '15.00')]);
    expect(suggestion.totalMinor?.source).toBe('ocr');
    expect(suggestion.vendorName?.source).toBe('qr');
  });
});
