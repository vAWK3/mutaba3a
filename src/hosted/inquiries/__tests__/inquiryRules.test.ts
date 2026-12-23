import { describe, expect, it } from 'vitest';
import { bookRecordOf, ownerRecordOf, questionOfFinding, reasonEvent, reasonKey, reasonsFor, subjectOfDocument } from '../inquiryRules';

/** MUT-1564, MUT-2439, MUT-2440: what can be asked about which record, and where a question opens. */
const bare = { expense: true, hasFile: false };
const income = { expense: false, hasFile: true };

describe('the chips', () => {
  it('a category is an expense’s only', () => {
    expect(reasonsFor(bare)).toContain('wrong_category');
    expect(reasonsFor(income)).not.toContain('wrong_category');
  });
  it('the words follow the record', () => {
    expect(reasonKey('missing_receipt', bare)).toBe('hosted.inquiry.reason.missingReceipt');
    expect(reasonKey('missing_receipt', { expense: true, hasFile: true })).toBe('hosted.inquiry.reason.unclearReceipt');
    expect(reasonKey('missing_receipt', income)).toBe('hosted.inquiry.reason.missingDocument');
    expect([reasonKey('unknown_counterparty', bare), reasonKey('unknown_counterparty', income)]).toEqual(['hosted.inquiry.reason.whoSupplier', 'hosted.inquiry.reason.whoCustomer']);
  });
  it('one event value for one, several or none', () => {
    expect([reasonEvent([]), reasonEvent(['unclear_amount']), reasonEvent(['unclear_amount', 'missing_receipt'])]).toEqual(['none', 'unclear_amount', 'several']);
  });
});

describe('where it opens', () => {
  it('the owner’s records and the client book’s; what has no pane of its own is null', () => {
    expect(ownerRecordOf('p', { type: 'expense', id: 'e' })).toEqual({ to: '/p/p/expenses', search: { expense: 'e' } });
    expect(ownerRecordOf('p', { type: 'issued_document', id: 'd' })?.to).toBe('/p/p/documents/issued/d');
    expect(ownerRecordOf('p', { type: 'external_invoice', id: 'x' })).toBeNull();
    expect(bookRecordOf('p', { type: 'expense', id: 'e' })).toEqual({ to: '/client-books/p', search: { entry: 'e' } });
    expect(bookRecordOf('p', { type: 'income_entry', id: 'i' })).toBeNull();
  });
  it('a gallery receipt is about its expense; one on no expense cannot be asked about', () => {
    expect(subjectOfDocument({ kind: 'receipt', key: 'k', date: '', item: { id: 'r', expenseId: 'e' } } as never)).toEqual({ type: 'expense', id: 'e' });
    expect(subjectOfDocument({ kind: 'receipt', key: 'k', date: '', item: { id: 'r', expenseId: null } } as never)).toBeNull();
  });
});

describe('from a Books check finding', () => {
  const side = (id: string, found = true) => ({ of: 'expense', id, found });
  it('one readable expense, with the rule’s reason', () => {
    expect(questionOfFinding({ rule: 'R4', actionArgs: {} }, [side('e')])).toEqual({ subject: { type: 'expense', id: 'e' }, reason: 'missing_receipt' });
    expect(questionOfFinding({ rule: 'R7', actionArgs: { field: 'categoryId' } as never }, [side('e')])?.reason).toBe('wrong_category');
    expect(questionOfFinding({ rule: 'R10', actionArgs: {} }, [side('e')])?.reason).toBeNull();
  });
  it('nothing for a group, or a record the accountant cannot read', () => {
    expect(questionOfFinding({ rule: 'R6', actionArgs: {} }, [side('a'), side('b')])).toBeNull();
    expect(questionOfFinding({ rule: 'R4', actionArgs: {} }, [side('e', false)])).toBeNull();
  });
});
