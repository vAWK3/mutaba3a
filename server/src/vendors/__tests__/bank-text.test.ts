import { describe, expect, it } from 'vitest';
import { readBankText } from '../bank-text.js';

describe('MUT-2768: the vendor behind a bank card name', () => {
  it('reads both Microsoft texts as Microsoft', () => {
    for (const text of ['MICROSOFT#G1417983 MSBILL.INFO', 'MSFT * E0400ABCDE', 'Microsoft']) {
      expect(readBankText(text)).toMatchObject({ vendorKey: 'microsoft', vendorName: 'Microsoft', known: true });
    }
    expect(readBankText('MICROSOFT#G1417983 MSBILL.INFO').reference).toBe('G1417983');
  });

  it('takes the vendor after a processor’s prefix', () => {
    expect(readBankText('PAYPAL *ACMETOOLS')).toMatchObject({ vendorKey: 'acmetools', processor: 'PayPal' });
    expect(readBankText('SQ *BLUE KETTLE')).toMatchObject({ vendorKey: 'blue kettle', processor: 'Square' });
    expect(readBankText('PADDLE.NET* NOTELY')).toMatchObject({ vendorKey: 'notely' });
    expect(readBankText('ביט - מאפיית השקד')).toMatchObject({ vendorKey: 'מאפיית השקד' });
    expect(readBankText('باي بال * مكتبة النور').vendorKey).toBe('مكتبه النور');
  });

  it('reads a processor or a generic word alone as no vendor', () => {
    for (const text of ['PAYPAL', 'ביט', 'פייבוקס', 'BIT 0541234567', 'CHEQUE 000123', 'העברה 55231', 'سحب ATM', '']) {
      expect(readBankText(text)).toMatchObject({ vendorKey: '', vendorName: null });
    }
  });

  it('drops reference tokens in three languages and keeps short numbers', () => {
    expect(readBankText('חנות הדס 98213345')).toMatchObject({ vendorName: 'חנות הדס', reference: '98213345', known: false });
    expect(readBankText('مطبعة الزيتون INV-20441').reference).toBe('INV-20441');
    expect(readBankText('Studio 54').vendorName).toBe('Studio 54');
    expect(readBankText('ACME HOSTING *8812').reference).toBe('8812');
    expect(readBankText('HELP.ACME.COM ACME').vendorName).toBe('ACME');
  });

  it('takes the town and country a card line ends with off the end only', () => {
    expect(readBankText('BLUE KETTLE HAIFA IL').vendorName).toBe('BLUE KETTLE');
    expect(readBankText('דפוס הנחל תל אביב').vendorName).toBe('דפוס הנחל');
    expect(readBankText('مخبز السنابل الناصرة').vendorName).toBe('مخبز السنابل');
    expect(readBankText('Haifa Print').vendorName).toBe('Haifa Print');
    expect(readBankText('חיפה').vendorName).toBe('חיפה');
  });

  it('leaves the text it was given unchanged', () => {
    const text = 'MICROSOFT#G1417983 MSBILL.INFO';
    readBankText(text);
    expect(text).toBe('MICROSOFT#G1417983 MSBILL.INFO');
  });
});
