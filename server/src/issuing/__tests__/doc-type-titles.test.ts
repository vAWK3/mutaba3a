import { describe, expect, it } from 'vitest';
import { docTypeTitle, packBefore } from '../labels.js';

describe('MUT-2037: the printed title follows the pack a document was issued under', () => {
  it('compares pack versions numerically', () => {
    expect(packBefore('1.2.0', '1.3.0')).toBe(true);
    expect(packBefore('1.10.0', '1.3.0')).toBe(false);
    expect(packBefore('1.3.0', '1.3.0')).toBe(false);
  });

  it('an older document keeps its name; a new one takes the Tax Authority name', () => {
    expect(docTypeTitle('he', 'PAYMENT_REQUEST', '1.2.0')).toBe('דרישת תשלום');
    expect(docTypeTitle('he', 'PAYMENT_REQUEST', '1.3.0')).toBe('חשבונית עסקה');
    expect(docTypeTitle('ar', 'TAX_INVOICE_RECEIPT', '1.2.0')).toBe('فاتورة ضريبية وإيصال');
    expect(docTypeTitle('ar', 'TAX_INVOICE_RECEIPT')).toBe('فاتورة ضريبية/إيصال');
    expect(docTypeTitle('en', 'CREDIT_NOTE', '1.3.0')).toBe('Credit note');
    expect(docTypeTitle('he', 'CREDIT_NOTE', '1.3.0')).toBe('חשבונית מס זיכוי');
  });
});
