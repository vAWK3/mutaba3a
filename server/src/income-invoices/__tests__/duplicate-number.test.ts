import { describe, expect, it, vi } from 'vitest';
import type { IncomeInvoiceRecord, LedgerStore } from '../../repositories/ports.js';
import { closeDuplicateNumber, DUPLICATE_FILE_RETENTION_MS } from '../duplicate-number.js';

/** MUT-1297 (ADR-458 decision 6): which item a repeated number closes, over a stand-in store. */

const AT = new Date('2026-11-06T09:00:00Z');
const item = (over: Partial<IncomeInvoiceRecord>): IncomeInvoiceRecord =>
  ({ id: 'b', organizationId: 'org', source: 'EMAIL', status: 'TO_REVIEW', readNumber: '3381', docType: 'TAX_INVOICE', read: { number: { value: '3381' } }, edited: null, createdAt: AT, version: 1, ...over }) as IncomeInvoiceRecord;

function storeWith(others: IncomeInvoiceRecord[], external = false) {
  const closeAsDuplicate = vi.fn(async () => true);
  const append = vi.fn(async () => undefined);
  const matchFacts = vi.fn(async () => ({ sameNumber: external ? { entryKind: 'OWED', entryId: 'r1' } : null, documentedReceivableIds: [], documentedPaymentIds: [], customers: [] }));
  const store = { incomeInvoices: { sameNumber: vi.fn(async () => others), matchFacts, closeAsDuplicate }, audit: { append } } as unknown as LedgerStore;
  return { store, closeAsDuplicate, append, matchFacts };
}

describe('closeDuplicateNumber', () => {
  it('an older live item with the number closes this one, kept 30 days', async () => {
    const { store, closeAsDuplicate, append } = storeWith([item({ id: 'a', source: 'UPLOAD', createdAt: new Date(AT.getTime() - 1) })]);
    expect(await closeDuplicateNumber(store, item({}), AT)).toBe(true);
    expect(closeAsDuplicate).toHaveBeenCalledWith('b', 'a', AT, new Date(AT.getTime() + DUPLICATE_FILE_RETENTION_MS));
    expect(append).toHaveBeenCalledWith(expect.objectContaining({ action: 'income_invoice.closed_duplicate', entityId: 'b', metadata: { duplicateOf: 'a' } }));
  });

  it('a live external invoice with the number closes it with no item to point at', async () => {
    const { store, closeAsDuplicate } = storeWith([], true);
    expect(await closeDuplicateNumber(store, item({}), AT)).toBe(true);
    expect(closeAsDuplicate).toHaveBeenCalledWith('b', null, AT, expect.any(Date));
  });

  it('a newer emailed item is closed instead; a newer upload is left', async () => {
    const later = new Date(AT.getTime() + 1);
    const { store, closeAsDuplicate } = storeWith([item({ id: 'c', createdAt: later }), item({ id: 'd', source: 'UPLOAD', createdAt: later })]);
    expect(await closeDuplicateNumber(store, item({}), AT)).toBe(false);
    expect(closeAsDuplicate.mock.calls).toEqual([['c', 'b', AT, expect.any(Date)]]);
  });

  it('an upload, an item without a number, or one no longer To review asks nothing', async () => {
    for (const over of [{ source: 'UPLOAD' as const }, { readNumber: null }, { status: 'APPROVED' as const }]) {
      const { store, closeAsDuplicate } = storeWith([item({ id: 'a', createdAt: new Date(0) })]);
      expect(await closeDuplicateNumber(store, item(over), AT)).toBe(false);
      expect(closeAsDuplicate).not.toHaveBeenCalled();
    }
  });
});
