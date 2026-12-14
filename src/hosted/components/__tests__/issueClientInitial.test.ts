import { describe, expect, it } from 'vitest';
import { issueClientInitial } from '../customerFormValues';

/** MUT-1967 (MUT-1951 D3): what the issue flow's Add client starts with, from the typed text and the document type. */
describe('issueClientInitial', () => {
  it('nine digits are the number, on Business, whatever the document', () => {
    expect(issueClientInitial(' 515-234 565 ', 'RECEIPT')).toMatchObject({ kind: 'BUSINESS', taxId: '515234565', name: '' });
  });
  it('a name starts on Business for a tax invoice or invoice-receipt', () => {
    expect(issueClientInitial('Galilee Bakery', 'TAX_INVOICE')).toMatchObject({ kind: 'BUSINESS', name: 'Galilee Bakery', taxId: '' });
    expect(issueClientInitial('Galilee Bakery', 'TAX_INVOICE_RECEIPT')).toMatchObject({ kind: 'BUSINESS' });
  });
  it('other documents keep today’s default, Person', () => {
    expect(issueClientInitial('Nour', 'PAYMENT_REQUEST')).toMatchObject({ kind: 'PERSON', name: 'Nour' });
    expect(issueClientInitial('Nour', 'CREDIT_NOTE')).toMatchObject({ kind: 'PERSON' });
    expect(issueClientInitial('12345678', 'TAX_INVOICE')).toMatchObject({ kind: 'BUSINESS', name: '12345678', taxId: '' });
  });
});
