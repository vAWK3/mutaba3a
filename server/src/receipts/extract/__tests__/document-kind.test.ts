import { describe, expect, it } from 'vitest';
import { classifyDocumentKind } from '../document-kind.js';
import { orderedRows } from '../rows.js';
import { receipt } from './fixtures.js';

/** MUT-1421: the document's kind from its title words (Hebrew, Arabic, English), table. */
const kindOf = (lines: string[]) => classifyDocumentKind(orderedRows(receipt(lines)))?.value ?? null;

describe('document kind', () => {
  it.each([
    ['Hebrew receipt', ['נגריית אלפא בע"מ', 'קבלה מספר 4411', 'סה"כ 120.00'], 'RECEIPT'],
    ['Arabic receipt', ['مكتبة الأمل', 'إيصال رقم 4411', 'المجموع 120.00'], 'RECEIPT'],
    ['English receipt', ['Alpha Print', 'Receipt No. 4411', 'Total 120.00'], 'RECEIPT'],
    ['Hebrew bill (older spelling)', ['נגריית אלפא בע"מ', '\u05D7\u05E9\u05D1\u05D5\u05DF \u05E2\u05E1\u05E7\u05D4 7731', 'סה"כ 585.00'], 'BILL'],
    ['Hebrew bill (חשבונית עסקה)', ['נגריית אלפא בע"מ', 'חשבונית עסקה 7731', 'סה"כ 585.00'], 'BILL'],
    ['Arabic bill', ['مطبعة الأمل', 'فاتورة صفقة رقم 7731', 'المجموع 585.00'], 'BILL'],
    ['proforma', ['Alpha Print', 'Proforma Invoice 7731', 'Total 585.00'], 'BILL'],
    ['Hebrew tax invoice', ['נגריית אלפא בע"מ', 'חשבונית מס 3381', 'סה"כ 1180.00'], 'TAX_INVOICE'],
    ['Arabic tax invoice', ['مطبعة الأمل', 'فاتورة ضريبية رقم 3381', 'المجموع 1180.00'], 'TAX_INVOICE'],
    ['English tax invoice', ['Alpha Print', 'Tax Invoice 3381', 'Total 1180.00'], 'TAX_INVOICE'],
    ['Hebrew tax invoice receipt', ['נגריית אלפא בע"מ', 'חשבונית מס / קבלה 5520', 'סה"כ 1180.00'], 'TAX_INVOICE_RECEIPT'],
    ['Hebrew tax invoice receipt, spaced', ['נגריית אלפא בע"מ', 'חשבונית מס קבלה 5520', 'סה"כ 1180.00'], 'TAX_INVOICE_RECEIPT'],
    ['English invoice-receipt', ['Alpha Print', 'Tax Invoice / Receipt 5520'], 'TAX_INVOICE_RECEIPT'],
    ['Arabic invoice-receipt', ['مطبعة الأمل', 'فاتورة ضريبية وإيصال 5520'], 'TAX_INVOICE_RECEIPT'],
    ['title rows apart: invoice then receipt', ['Alpha Print', 'חשבונית מס', 'קבלה', 'סה"כ 1180.00'], 'TAX_INVOICE_RECEIPT'],
    ['Hebrew credit note is not a tax invoice', ['נגריית אלפא בע"מ', 'חשבונית מס זיכוי 1043', 'סה"כ 234.00'], 'CREDIT_NOTE'],
    ['Hebrew credit note, slashed title', ['נגריית אלפא בע"מ', 'חשבונית מס/זיכוי 1043', 'סה"כ 234.00'], 'CREDIT_NOTE'],
    ['Hebrew credit invoice', ['נגריית אלפא בע"מ', 'חשבונית זיכוי 1043', 'סה"כ 234.00'], 'CREDIT_NOTE'],
    ['Hebrew credit certificate', ['נגריית אלפא בע"מ', 'תעודת זיכוי 1043'], 'CREDIT_NOTE'],
    ['Arabic credit note', ['مطبعة الأمل', 'إشعار دائن رقم 1043', 'المجموع 234.00'], 'CREDIT_NOTE'],
    ['Arabic credit note, bare alef', ['مطبعة الأمل', 'اشعار دائن 1043'], 'CREDIT_NOTE'],
    ['English credit note', ['Alpha Print', 'Credit Note 1043', 'Total 234.00'], 'CREDIT_NOTE'],
    ['English tax credit note', ['Alpha Print', 'Tax Credit Note 1043'], 'CREDIT_NOTE'],
    ['English credit memo', ['Alpha Print', 'Credit Memo 1043'], 'CREDIT_NOTE'],
    ['credit note beside a tax invoice row', ['Alpha Print', 'Tax Invoice', 'Credit Note 1043'], 'CREDIT_NOTE'],
    ['Hebrew delivery note (MUT-2177)', ['נגריית אלפא בע"מ', 'תעודת משלוח 5534', 'כמות 4'], 'DELIVERY_NOTE'],
    ['Arabic delivery note, سند تسليم', ['مطبعة الأمل', 'سند تسليم رقم 5534'], 'DELIVERY_NOTE'],
    ['Arabic delivery note, شهادة إرسال', ['مطبعة الأمل', 'شهادة إرسال 5534'], 'DELIVERY_NOTE'],
    ['English delivery note', ['Alpha Print', 'Delivery Note 5534'], 'DELIVERY_NOTE'],
    ['Hebrew order', ['נגריית אלפא בע"מ', 'הזמנת רכש 8821'], 'ORDER'],
    ['Hebrew order, numbered', ['נגריית אלפא בע"מ', 'הזמנה מספר 8821'], 'ORDER'],
    ['Arabic order', ['مطبعة الأمل', 'طلبية رقم 8821'], 'ORDER'],
    ['English purchase order', ['Alpha Print', 'Purchase Order 8821'], 'ORDER'],
    ['a card slip: masked number and an approval', ['סניף 12', 'כרטיס ****4417', 'מספר אישור 8842', 'סכום עסקה 120.00'], 'CARD_SLIP'],
  ])('%s', (_name, lines, expected) => {
    expect(kindOf(lines)).toBe(expected);
  });

  it.each([
    ['no title at all', ['מכולת הדר', 'לחם 8.90', 'סה"כ 8.90']],
    ['a bill that also says receipt in its title zone is a tie', ['Alpha Print', 'Proforma Invoice 7731', 'Receipt copy', 'Total 585.00']],
    ['receipt words only in the body, far below the title', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'שלחו את הקבלה למייל']],
    ['a card refund slip (עסקת זיכוי)', ['סופר דוד', 'עסקת זיכוי', 'סה"כ 45.00']],
    ['a gift voucher (שובר זיכוי)', ['סופר דוד', 'שובר זיכוי 100.00', 'סה"כ 100.00']],
    ['a tax invoice that says «בגין הזמנה» keeps its kind', ['נגריית אלפא בע"מ', 'בגין הזמנה 7731']],
    ['a bare P.O. Box is an address, not an order', ['Alpha Print', 'PO Box 123', 'Total 234.00']],
    ['a delivery note and a tax invoice in one title is a tie', ['Alpha Print', 'Delivery Note', 'Tax Invoice 3381']],
    ['a debit note is a supplier charge', ['Alpha Print', 'Debit Note 1043', 'Total 234.00']],
    ['Arabic debit note', ['مطبعة الأمل', 'إشعار مدين 1043']],
    ['credit words only in the body, far below the title', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'we issued a credit note last week']],
    ['a masked card with no approval word', ['כרטיס ****4417', 'סה"כ 120.00']],
  ])('says nothing: %s', (_name, lines) => {
    expect(kindOf(lines)).toBeNull();
  });
});
