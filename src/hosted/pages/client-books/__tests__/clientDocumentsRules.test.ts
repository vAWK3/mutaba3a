import { describe, expect, it } from 'vitest';
import type { ExternalInvoice, IssuedDocumentListItem, ReceiptListItem } from '../../../api/client';
import { parseClientBookSearch } from '../clientBooksRules';
import { arrowDelta, externalDocument, isPreviewable, issuedDocument, mergeDocumentsByDate, nextSourceToRead, onSide, parseDocumentKey, receiptDocument, stepIndex } from '../clientDocumentsRules';

const ID = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const receipt = (n: number, date: string, undated = false) => receiptDocument({ id: ID(n), invoiceOn: undated ? null : date, receivedOn: date, mimeType: 'image/png', filename: `r${n}.png` } as unknown as ReceiptListItem);
const issued = (n: number, date: string) => issuedDocument({ id: ID(n), documentDate: date, docType: 'TAX_INVOICE', number: n } as unknown as IssuedDocumentListItem);
const external = (n: number, date: string) => externalDocument({ id: ID(n), documentDate: date, number: String(n) } as unknown as ExternalInvoice);

describe('mergeDocumentsByDate', () => {
  it('merges the sources newest first, mixed kinds, ties by key', () => {
    const merged = mergeDocumentsByDate([
      { items: [receipt(1, '2026-11-20'), receipt(2, '2026-11-02')], exhausted: true },
      { items: [issued(3, '2026-11-20'), external(4, '2026-11-10')], exhausted: true },
    ]);
    expect(merged.items.map((d) => d.date)).toEqual(['2026-11-20', '2026-11-20', '2026-11-10', '2026-11-02']);
    expect(merged.safe).toBe(4);
  });

  it('counts as safe only what no unread document can precede', () => {
    const merged = mergeDocumentsByDate([
      { items: [receipt(1, '2026-11-28'), receipt(2, '2026-11-12')], exhausted: false },
      { items: [issued(3, '2026-11-25'), issued(4, '2026-11-05')], exhausted: true },
    ]);
    // the receipts' unread tail is dated 2026-11-12 or earlier: only documents after it are certain
    expect(merged.safe).toBe(2);
  });

  it('makes nothing safe while a source has not been read at all', () => {
    expect(mergeDocumentsByDate([{ items: [], exhausted: false }, { items: [issued(1, '2026-11-01')], exhausted: true }]).safe).toBe(0);
  });

  it('is bounded by the newest of several unread boundaries', () => {
    const merged = mergeDocumentsByDate([
      { items: [receipt(1, '2026-11-20'), receipt(2, '2026-11-15')], exhausted: false },
      { items: [receipt(3, '2026-11-18', true), receipt(4, '2026-11-03', true)], exhausted: false },
    ]);
    expect(merged.items.filter((d) => d.date > '2026-11-15').length).toBe(2);
    expect(merged.safe).toBe(2);
  });
});

describe('nextSourceToRead', () => {
  it('reads the unread one first, then the one whose tail is newest, and none when all ended', () => {
    expect(nextSourceToRead([{ items: [receipt(1, '2026-11-01')], exhausted: false }, { items: [], exhausted: false }])).toBe(1);
    expect(nextSourceToRead([{ items: [receipt(1, '2026-11-20')], exhausted: false }, { items: [receipt(2, '2026-11-05')], exhausted: false }])).toBe(0);
    expect(nextSourceToRead([{ items: [], exhausted: true }])).toBe(-1);
  });
});

describe('documents helpers', () => {
  it('dates a receipt by its invoice date, else its upload day', () => {
    expect(receiptDocument({ id: ID(1), invoiceOn: null, receivedOn: '2026-11-09' } as unknown as ReceiptListItem).date).toBe('2026-11-09');
  });
  it('splits sides: income is issued and issued elsewhere, expenses are receipts', () => {
    const all = [receipt(1, '2026-11-01'), issued(2, '2026-11-02'), external(3, '2026-11-03')];
    expect(onSide(all, 'income').map((d) => d.kind)).toEqual(['issued', 'external']);
    expect(onSide(all, 'expenses').map((d) => d.kind)).toEqual(['receipt']);
    expect(onSide(all, 'all')).toHaveLength(3);
  });
  it('steps without wrapping', () => {
    expect(stepIndex(0, -1, 3)).toBeNull();
    expect(stepIndex(2, 1, 3)).toBeNull();
    expect(stepIndex(1, 1, 3)).toBe(2);
  });
  it('mirrors the arrow keys in right-to-left', () => {
    expect(arrowDelta('ArrowRight', false)).toBe(1);
    expect(arrowDelta('ArrowLeft', false)).toBe(-1);
    expect(arrowDelta('ArrowLeft', true)).toBe(1);
    expect(arrowDelta('ArrowRight', true)).toBe(-1);
    expect(arrowDelta('Enter', false)).toBeNull();
  });
  it('previews a PDF or an image and nothing else', () => {
    expect(isPreviewable('application/pdf')).toBe(true);
    expect(isPreviewable('image/png')).toBe(true);
    expect(isPreviewable('image/heic')).toBe(false);
    expect(isPreviewable(undefined)).toBe(false);
  });
  it('keeps layout and doc in the search only where they are valid', () => {
    expect(parseDocumentKey(`receipt:${ID(1)}`)).toBe(`receipt:${ID(1)}`);
    expect(parseDocumentKey('receipt:nope')).toBeUndefined();
    expect(parseClientBookSearch({ layout: 'gallery', doc: `issued:${ID(2)}` })).toEqual({ layout: 'gallery', doc: `issued:${ID(2)}` });
    expect(parseClientBookSearch({ layout: 'gallery', view: 'invoices' })).toEqual({ view: 'invoices' });
    expect(parseClientBookSearch({ layout: 'grid', doc: 'x' })).toEqual({});
  });
});
