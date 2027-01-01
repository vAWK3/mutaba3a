import { describe, expect, it } from 'vitest';
import { extractReceipt } from '../extract.js';
import { receipt, REG_VALID_COMPANY, REG_VALID_DEALER, type Segment } from './fixtures.js';

/** MUT-591: the legal issuer and its number on a vendor-made invoice PDF. Invented rows only. */

type Rows = Parameters<typeof receipt>[0];
const pdf = (rows: Rows, ownNames?: string[]) => extractReceipt({ pdfText: 'x', lines: receipt(rows) }, { readerVersion: 't', ...(ownNames ? { ownNames } : {}) });
const vendor = (rows: Rows, ownNames?: string[]) => pdf(rows, ownNames).vendorName?.value;
const cols = (left: string, right: string): Segment[] => [
  { text: left, x: 10 },
  { text: right, x: 260 },
];

/** Four rows of title and dates, so no company heads the document. */
const HEADING = ['Invoice', 'Invoice number 7', 'Date of issue 13/05/2026', 'Date due 13/05/2026'];

describe('MUT-591: the vendor is the issuer', () => {
  it.each([
    ['en: under "Issued by", beside the bill-to column', ['Invoice', cols('Billed to', 'Issued by'), cols('Northwind Ltd', 'Harbor Software Ltd'), cols('Haifa', 'London')], 'Harbor Software Ltd'],
    ['he: after «מאת:»', ['חשבון', 'סיכום החודש', 'פרטים', 'שורה נוספת', 'מאת: גלי הים בע"מ'], 'גלי הים בע"מ'],
    ['ar: after «البائع:»', ['فاتورة', 'تفاصيل الطلب', 'البائع: شركة النور للبرمجيات ذ.م.م'], 'شركة النور للبرمجيات ذ.م.م'],
  ] as Array<[string, Rows, string]>)('%s', (_name, rows, name) => {
    expect(vendor(rows)).toBe(name);
  });

  it.each([
    ['en: the only company, in the footer, over the brand at the top', ['Skyline', 'Total $10.00', 'Skyline Media Ltd, 5 Hill Road, London'], 'Skyline Media Ltd'],
    ['he: after the document title on one line', ['לכבוד: דנה לוי', 'חשבונית חודשית - כבישי הצפון בע"מ'], 'כבישי הצפון בע"מ'],
    ['en: beside the bill-to heading', ['Invoice', 'Invoice number 7', 'Date of issue March 8, 2026', 'Date due March 8, 2026', cols('Acme Labs, PBC', 'Bill to'), cols('5 Market Street', 'Dana Levi')], 'Acme Labs, PBC'],
    ['en: over a title that is not a name', ['Billing Summary', 'Contoso Harbour Limited', 'Total USD 31.40'], 'Contoso Harbour Limited'],
  ] as Array<[string, Rows, string]>)('%s', (_name, rows, name) => {
    expect(vendor(rows)).toBe(name);
  });

  it('a name at the top stays over an unrelated company further down', () => {
    expect(vendor(['Dana Design', 'Invoice number 7', 'Total $10.00', 'Delivery: Fast Couriers Ltd'])).toBe('Dana Design');
  });

  it('a company named mid-sentence is no labelled issuer', () => {
    expect(vendor(['Dana Design', 'Invoice number 7', 'Total $10.00', 'An authorised seller of Far Goods Ltd'])).toBe('Dana Design');
  });

  it('never the customer’s company beside an issuer label with its own value', () => {
    expect(vendor([...HEADING, 'Bill to', 'Northwind Traders Ltd', 'Total $10.00', 'Issued by: Dana'])).toBeUndefined();
  });

  it('“Invoice to …” never ends the bill-to block', () => {
    expect(pdf(['Bill to', 'Invoice to Northwind Traders Ltd', `Company No ${REG_VALID_COMPANY}`]).registrationNo?.value).toBeUndefined();
  });

  it('never the customer’s company under the bill-to heading', () => {
    expect(vendor(['Invoice', 'Bill to', 'Northwind Traders Ltd', 'Total $10.00'])).toBeUndefined();
  });

  it('never the profile’s own company', () => {
    expect(vendor(['Invoice', 'Invoice number 7', 'Northwind Traders Ltd', 'Total $10.00'], ['Northwind Traders Ltd'])).toBeUndefined();
  });

  it('never a bank or the software that produced the document', () => {
    expect(vendor(['Invoice', 'Bank name: Far Bank Ltd', 'Powered by Docs Tool Ltd', 'Total $10.00'])).toBeUndefined();
  });

  it('two companies and nothing to tell them apart: neither', () => {
    expect(vendor([...HEADING, 'Northwind Traders Ltd', 'Harbor Software Ltd', 'Total $10.00'])).toBeUndefined();
  });

  it('two companies: the one beside a registration number', () => {
    expect(vendor([...HEADING, 'Northwind Traders Ltd', `Harbor Software Ltd Company No ${REG_VALID_COMPANY}`])).toBe('Harbor Software Ltd');
  });

  it('a photo keeps the shop’s own heading', () => {
    expect(extractReceipt({ lines: receipt(['קפה הגן', 'סה"כ 10.00', 'חברת הסליקה אחת בע"מ']) }, { readerVersion: 't' }).vendorName?.value).toBe('קפה הגן');
  });

  it('a table’s header is never a name', () => {
    expect(vendor(['אישור תשלום 55', 'תאריך רישיון מחוז תיאור', 'התשלום אסמכתא פריט תשלום'])).toBeUndefined();
  });
});

describe('MUT-591: the vendor’s number among two', () => {
  const registration = (rows: Rows) => pdf(rows).registrationNo?.value;

  it.each([
    ['he: a number also labelled ת.ז is the customer’s', [`ח.פ ${REG_VALID_DEALER} ח.פ/ע.מ: ${REG_VALID_COMPANY}`, `ת.ז ${REG_VALID_DEALER}`]],
    ['ar: a number also labelled رقم الهوية is the customer’s', [`مشتغل مرخص ${REG_VALID_DEALER} رقم الشركة ${REG_VALID_COMPANY}`, `رقم الهوية ${REG_VALID_DEALER}`]],
    ['en: a number also labelled ID No is the customer’s', [`Reg No ${REG_VALID_DEALER}`, `ID No ${REG_VALID_DEALER}`, `Company No ${REG_VALID_COMPANY}`]],
    ['he: the number on the issuer’s own line wins', [`ע.מ. ${REG_VALID_DEALER}`, `גלי הים בע"מ ח.פ ${REG_VALID_COMPANY}`]],
  ])('%s', (_name, rows) => {
    expect(registration(rows)).toBe(REG_VALID_COMPANY);
  });

  it('an exempt dealer’s only number is their ID', () => {
    expect(registration(['עוסק פטור', `ע.מ/ת.ז ${REG_VALID_DEALER}`])).toBe(REG_VALID_DEALER);
  });

  it('a line titling the document and naming a company ends the bill-to block', () => {
    const read = pdf(['לכבוד: דנה לוי', 'כתובת 5', 'חשבונית חודשית - כבישי הצפון בע"מ', `ח.פ ${REG_VALID_COMPANY}`]);
    expect(read.registrationNo?.value).toBe(REG_VALID_COMPANY);
  });
});
