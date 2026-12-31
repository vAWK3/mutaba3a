import { describe, expect, it } from 'vitest';
import { compareNumbers, type DocumentNumber, type DocumentNumberKind } from '../identifiers.js';

const n = (kind: DocumentNumberKind, value: string, more: Partial<DocumentNumber> = {}): DocumentNumber => ({ kind, value, sure: true, ...more });

describe('what two documents’ numbers say (MUT-2764)', () => {
  it('one number of one kind is one document, however it is written', () => {
    expect(compareNumbers([n('INVOICE', 'INV-2026/0042')], [n('INVOICE', '2026 0042')])).toEqual({ says: 'same', on: n('INVOICE', 'INV-2026/0042') });
  });

  it('two confirmation numbers are two payments', () => {
    expect(compareNumbers([n('PAYMENT', '880014')], [n('PAYMENT', '880015')]).says).toBe('different');
  });

  it('a shared number outweighs one that differs', () => {
    expect(compareNumbers([n('ORDER', '9001'), n('INVOICE', '47820')], [n('ORDER', '9002'), n('INVOICE', '47820')]).says).toBe('same');
  });

  it('kinds never mix: an invoice and its receipt are left to the amount and date', () => {
    expect(compareNumbers([n('INVOICE', '47820')], [n('RECEIPT', '1200')]).says).toBe('unknown');
    expect(compareNumbers([n('INVOICE', '47820')], [n('RECEIPT', '47820')]).says).toBe('unknown');
  });

  it('a credit note is linked to the invoice it names, from either side, and never the same as it', () => {
    const note = [n('CREDIT_NOTE', '77'), n('INVOICE', '47820', { refersTo: true })];
    expect(compareNumbers(note, [n('INVOICE', '47820')]).says).toBe('linked');
    expect(compareNumbers([n('INVOICE', '47820')], note).says).toBe('linked');
    expect(compareNumbers(note, [n('INVOICE', '47821')]).says).toBe('unknown');
  });

  it('two credit notes on one invoice are told apart by their own numbers', () => {
    const about = n('INVOICE', '47820', { refersTo: true });
    expect(compareNumbers([n('CREDIT_NOTE', '771'), about], [n('CREDIT_NOTE', '772'), about]).says).toBe('different');
  });

  it('a number read without confidence, or too short, says nothing', () => {
    expect(compareNumbers([n('INVOICE', '47820', { sure: false })], [n('INVOICE', '47820')]).says).toBe('unknown');
    expect(compareNumbers([n('PAYMENT', '880014', { sure: false })], [n('PAYMENT', '880015')]).says).toBe('unknown');
    expect(compareNumbers([n('INVOICE', '7')], [n('INVOICE', '7')]).says).toBe('unknown');
    expect(compareNumbers([], [n('INVOICE', '47820')]).says).toBe('unknown');
  });

  // A subscription prints one order or payment reference every month under a new invoice number.
  it.each(['ORDER', 'PAYMENT'] as const)('differing invoice or receipt numbers are two documents, whatever %s number they share', (kind) => {
    const standing = n(kind, '55001');
    expect(compareNumbers([n('INVOICE', '47820'), standing], [n('INVOICE', '47911'), standing]).says).toBe('different');
    expect(compareNumbers([standing, n('RECEIPT', '1200')], [standing, n('RECEIPT', '1201')]).says).toBe('different');
  });

  it('order and payment numbers decide only when the documents’ own numbers say nothing', () => {
    expect(compareNumbers([n('PAYMENT', '880014')], [n('PAYMENT', '880014')]).says).toBe('same');
    expect(compareNumbers([n('INVOICE', '47820'), n('ORDER', '9001')], [n('ORDER', '9001')]).says).toBe('same');
    // An invoice and its receipt are of two kinds, so the order they both name speaks.
    expect(compareNumbers([n('INVOICE', '47820'), n('ORDER', '9001')], [n('RECEIPT', '1200'), n('ORDER', '9001')]).says).toBe('same');
  });

  it('one standing order number beside two payment numbers is two payments', () => {
    expect(compareNumbers([n('ORDER', '9001'), n('PAYMENT', '880014')], [n('ORDER', '9001'), n('PAYMENT', '880015')]).says).toBe('different');
  });

  it('a shared order number never overrides own numbers that differ and whose kind was not read', () => {
    expect(compareNumbers([n('DOCUMENT', '47820'), n('ORDER', '9001')], [n('DOCUMENT', '47911'), n('ORDER', '9001')]).says).toBe('unknown');
  });
});
