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
    ['Hebrew bill (חשבון עסקה)', ['נגריית אלפא בע"מ', 'חשבון עסקה 7731', 'סה"כ 585.00'], 'BILL'],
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
    ['a card slip: masked number and an approval', ['סניף 12', 'כרטיס ****4417', 'מספר אישור 8842', 'סכום עסקה 120.00'], 'CARD_SLIP'],
  ])('%s', (_name, lines, expected) => {
    expect(kindOf(lines)).toBe(expected);
  });

  it.each([
    ['no title at all', ['מכולת הדר', 'לחם 8.90', 'סה"כ 8.90']],
    ['a bill that also says receipt in its title zone is a tie', ['Alpha Print', 'Proforma Invoice 7731', 'Receipt copy', 'Total 585.00']],
    ['receipt words only in the body, far below the title', ['A', 'B', 'C', 'D', 'E', 'F', 'G', 'H', 'I', 'שלחו את הקבלה למייל']],
    ['a masked card with no approval word', ['כרטיס ****4417', 'סה"כ 120.00']],
  ])('says nothing: %s', (_name, lines) => {
    expect(kindOf(lines)).toBeNull();
  });
});
