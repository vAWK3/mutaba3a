import { describe, expect, it } from 'vitest';
import type { OcrResult } from '../../../receipts/ocr-client.js';
import { receipt } from '../../../receipts/extract/__tests__/fixtures.js';
import { defaultPack } from '../../../jurisdictions/index.js';
import { readIssuedInvoice } from '../read-issued-invoice.js';
import type { IssuedDocType, IssuedInvoiceReading } from '../types.js';

/**
 * MUT-507 (slice 2): what an invoice this business issued elsewhere says. Hand-built OCR lines, as the receipts reader's
 * tests build them. Registration numbers pass the Israeli check digit.
 */

const OWN_REG = '514567890';
const CUSTOMER_REG = '512345679';
const SUPPLIER_REG = '555555556';
const OTHER_REG = '301234563';

const READER = 'income-invoice-test-1';
const OWN = { registrationNumbers: [OWN_REG], names: ['נגריית אלפא', 'Alpha Carpentry', 'منجرة ألفا'] };

const page = (rows: Parameters<typeof receipt>[0], extra: Partial<OcrResult> = {}): OcrResult => ({ engine: 'test', lines: receipt(rows), pages: 1, ...extra });
const read = (ocr: OcrResult, own = OWN): IssuedInvoiceReading => readIssuedInvoice(ocr, { readerVersion: READER, own, pack: defaultPack() });
const value = <T>(field: { value: T } | null): T | null => field?.value ?? null;

/** A base64 TLV payload as JoFotara prints it (see receipts/extract/__tests__/qr-fixtures.ts). */
function tlvPayload(fields: ReadonlyArray<[number, string]>): string {
  return Buffer.concat(
    fields.map(([tag, text]) => {
      const bytes = Buffer.from(text, 'utf8');
      return Buffer.concat([Buffer.from([tag, bytes.length]), bytes]);
    }),
  ).toString('base64');
}

describe('readIssuedInvoice: a whole Hebrew tax invoice this business issued', () => {
  const reading = read(
    page([
      'נגריית אלפא בע"מ',
      `ח.פ ${OWN_REG}`,
      'חשבונית מס 3381',
      'תאריך: 01/11/2026',
      'לכבוד: בית קפה גמא',
      `ח.פ ${CUSTOMER_REG}`,
      'לתשלום עד: 30/11/2026',
      'סה"כ לפני מע"מ 1,000.00',
      'מע"מ 18% 180.00',
      'סה"כ לתשלום 1,180.00 ש"ח',
    ]),
  );

  it('reads the number, the dates, the currency and the money', () => {
    expect(reading.readerVersion).toBe(READER);
    expect(value(reading.docType)).toBe('TAX_INVOICE');
    expect(value(reading.number)).toBe('3381');
    expect(value(reading.documentDate)).toBe('2026-11-01');
    expect(value(reading.dueDate)).toBe('2026-11-30');
    expect(value(reading.currency)).toBe('ILS');
    expect(value(reading.grossMinor)).toBe('118000');
    expect(value(reading.vatMinor)).toBe('18000');
    expect(value(reading.netMinor)).toBe('100000');
    expect(value(reading.vatRateBasisPoints)).toBe(1800);
    expect(reading.rateUnusual).toBe(false);
  });

  it('reads who was billed and who issued it', () => {
    expect(value(reading.billedTo.name)).toBe('בית קפה גמא');
    expect(value(reading.billedTo.registrationNo)).toBe(CUSTOMER_REG);
    expect(value(reading.issuer.name)).toBe('נגריית אלפא בע"מ');
    expect(value(reading.issuer.registrationNo)).toBe(OWN_REG);
    expect(reading.billToYou).toBe(false);
  });

  it('carries a source and a confidence on every field it fills', () => {
    for (const field of [reading.number, reading.documentDate, reading.dueDate, reading.grossMinor, reading.netMinor, reading.docType, reading.billedTo.name]) {
      expect(field).not.toBeNull();
      expect(field!.source).toBe('ocr');
      expect(field!.confidence).toBeGreaterThanOrEqual(0.6);
      expect(field!.confidence).toBeLessThanOrEqual(1);
    }
  });
});

describe('readIssuedInvoice: the document type from its title', () => {
  const cases: ReadonlyArray<[language: string, title: string, expected: IssuedDocType]> = [
    ['he', 'חשבונית מס 1001', 'TAX_INVOICE'],
    ['he', 'חשבונית מס/קבלה 1002', 'INVOICE_RECEIPT'],
    ['he', 'חשבונית מס קבלה 1003', 'INVOICE_RECEIPT'],
    ['he', "קבלה מס' 1004", 'RECEIPT'],
    ['he', 'חשבונית זיכוי 1005', 'CREDIT_NOTE'],
    ['he', 'דוח Z 1006', 'DAILY_SUMMARY'],
    ['he', 'סיכום יומי', 'DAILY_SUMMARY'],
    ['he', 'דו"ח X', 'DAILY_SUMMARY'],
    ['ar', 'فاتورة ضريبية رقم 2001', 'TAX_INVOICE'],
    ['ar', 'فاتورة ضريبية/إيصال رقم 2002', 'INVOICE_RECEIPT'],
    ['ar', 'إيصال قبض رقم 2003', 'RECEIPT'],
    ['ar', 'إيصال رقم 2004', 'RECEIPT'],
    ['ar', 'إشعار دائن رقم 2005', 'CREDIT_NOTE'],
    ['ar', 'تقرير Z', 'DAILY_SUMMARY'],
    ['ar', 'ملخص يومي', 'DAILY_SUMMARY'],
    ['en', 'TAX INVOICE No. 3001', 'TAX_INVOICE'],
    ['en', 'Invoice/Receipt No. 3002', 'INVOICE_RECEIPT'],
    ['en', 'Tax Invoice / Receipt 3003', 'INVOICE_RECEIPT'],
    ['en', 'RECEIPT No. 3004', 'RECEIPT'],
    ['en', 'Credit Note No. 3005', 'CREDIT_NOTE'],
    ['en', 'Z Report', 'DAILY_SUMMARY'],
    ['en', 'Daily Summary', 'DAILY_SUMMARY'],
  ];

  it.each(cases)('%s: "%s" is %s', (_language, title, expected) => {
    const reading = read(page(['Vendor Name Ltd', title, 'Total 118.00 NIS']));
    expect(value(reading.docType)).toBe(expected);
  });

  it('the most specific title wins: an invoice-receipt is neither an invoice nor a receipt', () => {
    expect(value(read(page(['חשבונית מס/קבלה', 'סה"כ 50.00'])).docType)).toBe('INVOICE_RECEIPT');
  });

  it('a receipt that names the invoice it pays is still a receipt', () => {
    const reading = read(page(['קבלה 77', 'עבור חשבונית מס 3381', 'סה"כ 1,180.00 ש"ח']));
    expect(value(reading.docType)).toBe('RECEIPT');
  });

  it("an invoice's number label (חשבונית מס') is no tax invoice", () => {
    expect(read(page(["חשבונית מס' 12", 'סה"כ 50.00'])).docType).toBeNull();
  });

  it('a page with no title has no type', () => {
    expect(read(page(['Vendor Name Ltd', 'Total 118.00 NIS'])).docType).toBeNull();
  });
});

describe('readIssuedInvoice: QR codes win over the printed text', () => {
  it('takes the money, the date and the issuer from a JoFotara QR, not the printed lines', () => {
    const qr = tlvPayload([
      [1, 'Amman Fresh Market'],
      [2, '123456789012'],
      [3, '2026-11-20T10:30:00Z'],
      [4, '15.000'],
      [5, '2.069'],
    ]);
    const reading = read(page(['Some Other Shop', 'Tax Invoice 9', 'Date 01/10/2026', 'Total 99.00 NIS'], { qr: [qr] }));
    expect(reading.grossMinor).toEqual({ value: '15000', source: 'qr', confidence: 1 });
    expect(value(reading.currency)).toBe('JOD');
    expect(value(reading.vatMinor)).toBe('2069');
    expect(value(reading.netMinor)).toBe('12931');
    expect(reading.netMinor!.source).toBe('qr');
    expect(reading.documentDate).toEqual({ value: '2026-11-20', source: 'qr', confidence: 1 });
    expect(value(reading.issuer.name)).toBe('Amman Fresh Market');
  });
});

describe('readIssuedInvoice: the due date', () => {
  it.each([
    ['he', 'תאריך פירעון: 15/12/2026'],
    ['he', 'מועד תשלום 15/12/2026'],
    ['ar', 'تاريخ الاستحقاق: 15/12/2026'],
    ['en', 'Due date: 15/12/2026'],
    ['en', 'Payment due 15/12/2026'],
  ])('%s: "%s"', (_language, row) => {
    const reading = read(page(['Vendor Name Ltd', 'Tax Invoice 12', 'Date: 01/12/2026', row, 'Total 118.00 NIS']));
    expect(value(reading.documentDate)).toBe('2026-12-01');
    expect(value(reading.dueDate)).toBe('2026-12-15');
  });

  it('a due date on the same day as the document is kept', () => {
    expect(value(read(page(['Tax Invoice 12', 'Date: 01/12/2026', 'Due date: 01/12/2026', 'Total 118.00 NIS'])).dueDate)).toBe('2026-12-01');
  });

  it('a due date before the document date is a misread: null', () => {
    const reading = read(page(['Tax Invoice 12', 'Date: 01/12/2026', 'Due date: 15/11/2026', 'Total 118.00 NIS']));
    expect(value(reading.documentDate)).toBe('2026-12-01');
    expect(reading.dueDate).toBeNull();
  });

  it('a row printing the date and the due date side by side gives each its own', () => {
    const reading = read(page(['Tax Invoice 12', 'Date: 01/12/2026   Due date: 31/12/2026', 'Total 118.00 NIS']));
    expect(value(reading.dueDate)).toBe('2026-12-31');
  });

  it('reads a PDF text layer, marked as such', () => {
    const reading = read({ engine: 'test', lines: [], pages: 1, pdfText: 'Tax Invoice 12\nDate: 01/12/2026\nDue date: 31/12/2026\nTotal 118.00 NIS' });
    expect(reading.dueDate).toEqual({ value: '2026-12-31', source: 'pdf-text', confidence: expect.any(Number) });
    expect(reading.docType?.source).toBe('pdf-text');
  });

  it('no due label, no due date', () => {
    expect(read(page(['Tax Invoice 12', 'Date: 01/12/2026', 'Total 118.00 NIS'])).dueDate).toBeNull();
  });
});

describe('readIssuedInvoice: net, VAT and gross', () => {
  it('net and gross printed: the VAT is the difference', () => {
    const reading = read(page(['Tax Invoice 1', 'Subtotal 100.00', 'Total 118.00 NIS']));
    expect([value(reading.netMinor), value(reading.vatMinor), value(reading.grossMinor)]).toEqual(['10000', '1800', '11800']);
    expect(value(reading.vatRateBasisPoints)).toBe(1800);
    expect(reading.rateUnusual).toBe(false);
  });

  it('VAT and gross printed: the net is the difference', () => {
    const reading = read(page(['Tax Invoice 1', 'VAT 18% 18.00', 'Total 118.00 NIS']));
    expect([value(reading.netMinor), value(reading.vatMinor), value(reading.grossMinor)]).toEqual(['10000', '1800', '11800']);
  });

  it('net and VAT printed: the gross is the sum', () => {
    const reading = read(page(['Tax Invoice 1', 'Net amount 100.00', 'VAT 18.00', 'NIS']));
    expect([value(reading.netMinor), value(reading.vatMinor), value(reading.grossMinor)]).toEqual(['10000', '1800', '11800']);
  });

  it('three decimals stay exact in minor units (JOD)', () => {
    const reading = read(page(['فاتورة ضريبية 4', 'المبلغ قبل الضريبة 10.000', 'الضريبة 16% 1.600', 'الإجمالي 11.600 د.أ']));
    expect(value(reading.currency)).toBe('JOD');
    expect([value(reading.netMinor), value(reading.vatMinor), value(reading.grossMinor)]).toEqual(['10000', '1600', '11600']);
  });

  it('only a gross: no net and no VAT are guessed', () => {
    const reading = read(page(['Tax Invoice 1', 'Total 118.00 NIS']));
    expect(value(reading.grossMinor)).toBe('11800');
    expect(reading.netMinor).toBeNull();
    expect(reading.vatMinor).toBeNull();
    expect(reading.vatRateBasisPoints).toBeNull();
    expect(reading.rateUnusual).toBe(false);
  });

  it('an exempt dealer: net equals gross, VAT 0, rate 0, not unusual', () => {
    const reading = read(page(['קבלה 5', 'סה"כ לפני מע"מ 100.00', 'סה"כ 100.00 ש"ח']));
    expect([value(reading.netMinor), value(reading.vatMinor), value(reading.grossMinor)]).toEqual(['10000', '0', '10000']);
    expect(value(reading.vatRateBasisPoints)).toBe(0);
    expect(reading.rateUnusual).toBe(false);
  });
});

describe('readIssuedInvoice: an unusual VAT rate', () => {
  it('a printed 10% is flagged', () => {
    const reading = read(page(['Tax Invoice 1', 'Date: 01/11/2026', 'Subtotal 100.00', 'VAT 10% 10.00', 'Total 110.00 NIS']));
    expect(value(reading.vatRateBasisPoints)).toBe(1000);
    expect(reading.rateUnusual).toBe(true);
  });

  it('a rate derived from net and gross that is not the standard rate is flagged', () => {
    const reading = read(page(['Tax Invoice 1', 'Date: 01/11/2026', 'Subtotal 100.00', 'Total 112.00 NIS']));
    expect(value(reading.vatMinor)).toBe('1200');
    expect(value(reading.vatRateBasisPoints)).toBe(1200);
    expect(reading.rateUnusual).toBe(true);
  });

  it('the standard rate of the document date is not flagged, with a rounding minor unit', () => {
    const reading = read(page(['Tax Invoice 1', 'Date: 01/11/2026', 'Subtotal 123.45', 'Total 145.67 NIS']));
    expect(value(reading.vatMinor)).toBe('2222');
    expect(value(reading.vatRateBasisPoints)).toBe(1800);
    expect(reading.rateUnusual).toBe(false);
  });

  it('17% on a 2026 invoice is the old rate: flagged', () => {
    const reading = read(page(['Tax Invoice 1', 'Date: 01/11/2026', 'Subtotal 100.00', 'VAT 17% 17.00', 'Total 117.00 NIS']));
    expect(value(reading.vatRateBasisPoints)).toBe(1700);
    expect(reading.rateUnusual).toBe(true);
  });
});

describe('readIssuedInvoice: who was billed', () => {
  it('reads the name on the label row and the registration under it (Arabic)', () => {
    const reading = read(page(['شركة النور للتجارة', 'فاتورة ضريبية رقم 552', 'التاريخ: 05/11/2026', 'السادة: مطعم الزيتون', `رقم مشتغل ${CUSTOMER_REG}`, 'الإجمالي 236.00 شيكل']));
    expect(value(reading.billedTo.name)).toBe('مطعم الزيتون');
    expect(value(reading.billedTo.registrationNo)).toBe(CUSTOMER_REG);
  });

  it('reads the name on the row under a label that ends its row (English)', () => {
    const reading = read(page(['Alpha Carpentry Ltd', 'Tax Invoice 7', 'Bill to:', 'Gamma Cafe', '12 Herzl Street', 'Total 118.00 NIS']));
    expect(value(reading.billedTo.name)).toBe('Gamma Cafe');
    expect(reading.billedTo.registrationNo).toBeNull();
  });

  it('a block holding only a phone or an address names nobody: null, not a guess', () => {
    const reading = read(page(['Alpha Carpentry Ltd', 'Tax Invoice 7', 'Bill to:', '12 Herzl Street', 'Tel: 03-1234567', 'Total 118.00 NIS']));
    expect(reading.billedTo.name).toBeNull();
  });

  it('no bill-to block: nobody', () => {
    const reading = read(page(['Alpha Carpentry Ltd', 'Tax Invoice 7', 'Total 118.00 NIS']));
    expect(reading.billedTo).toEqual({ name: null, registrationNo: null });
  });
});

describe('readIssuedInvoice: the seller check (billToYou)', () => {
  it("a supplier's invoice billed to this profile's registration number is a bill to you", () => {
    const reading = read(page(['ספק העץ בע"מ', `ח.פ ${SUPPLIER_REG}`, 'חשבונית מס 900', 'לכבוד: נגריית אלפא', `ח.פ ${OWN_REG}`, 'סה"כ לתשלום 590.00 ש"ח']));
    expect(value(reading.issuer.registrationNo)).toBe(SUPPLIER_REG);
    expect(reading.billToYou).toBe(true);
  });

  it("a supplier's invoice billed to this profile's name (folded, any case) is a bill to you", () => {
    const reading = read(page(['Wood Supplies Ltd', `Company No. ${SUPPLIER_REG}`, 'Tax Invoice 901', 'Bill to: ALPHA CARPENTRY', 'Total 590.00 NIS']));
    expect(reading.billToYou).toBe(true);
  });

  it('this profile is the issuer: never a bill to you, even when the bill-to block names it too', () => {
    const reading = read(page(['נגריית אלפא בע"מ', `ח.פ ${OWN_REG}`, 'חשבונית מס 3381', 'לכבוד: נגריית אלפא', 'סה"כ לתשלום 590.00 ש"ח']));
    expect(value(reading.issuer.registrationNo)).toBe(OWN_REG);
    expect(reading.billToYou).toBe(false);
  });

  it("a supplier's invoice addressed to someone else is not a bill to you", () => {
    const reading = read(page(['ספק העץ בע"מ', `ח.פ ${SUPPLIER_REG}`, 'חשבונית מס 902', 'לכבוד: בית קפה גמא', `ח.פ ${OTHER_REG}`, 'סה"כ לתשלום 590.00 ש"ח']));
    expect(reading.billToYou).toBe(false);
  });

  it('nothing known about this profile: never a bill to you', () => {
    const reading = read(page(['ספק העץ בע"מ', `ח.פ ${SUPPLIER_REG}`, 'חשבונית מס 903', 'לכבוד: נגריית אלפא', 'סה"כ 590.00 ש"ח']), { registrationNumbers: [], names: [] });
    expect(reading.billToYou).toBe(false);
  });
});

describe('readIssuedInvoice: an empty page', () => {
  it('returns nulls and false without throwing', () => {
    const empty: IssuedInvoiceReading = {
      readerVersion: READER,
      number: null,
      documentDate: null,
      dueDate: null,
      currency: null,
      netMinor: null,
      vatMinor: null,
      grossMinor: null,
      vatRateBasisPoints: null,
      docType: null,
      billedTo: { name: null, registrationNo: null },
      issuer: { name: null, registrationNo: null },
      billToYou: false,
      rateUnusual: false,
      draft: false,
      copy: false,
    };
    expect(read({ engine: 'test', lines: [], pages: 0 })).toEqual(empty);
    expect(read({ engine: 'test', lines: [], pages: 1, pdfText: '   ', qr: [] })).toEqual(empty);
  });
});
