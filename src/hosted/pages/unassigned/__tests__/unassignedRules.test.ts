import { describe, expect, it } from 'vitest';
import { acceptBatch, filterFiles, moveTargets, parseUnassigned, readParty, refusalKey, sharedAbilities, usableSuggestion } from '../unassignedRules';
import { file, FILE_ID, listOf, suggests } from './unassignedFixture';

const TZ = 'Asia/Jerusalem';

describe('the address', () => {
  it('keeps what it knows and drops the rest', () => {
    expect(parseUnassigned({ q: 'paz', source: 'EMAIL', from: '2026-12-01', to: 'soon', file: `receipt:${FILE_ID(1)}`, other: 1 })).toEqual({ q: 'paz', source: 'EMAIL', from: '2026-12-01', file: `receipt:${FILE_ID(1)}` });
    expect(parseUnassigned({ q: 514, source: 'CLAUDE', file: 'x' })).toEqual({ q: '514' });
  });
});

describe('the filters', () => {
  const files = [file(1, { source: 'EMAIL', read: { ...file(1).read, party: 'N. Books' } }), file(2, { arrivedAt: '2026-12-20T22:30:00.000Z' }), file(3, suggests('SUPPLIER', 's', 'Gulf Feed', 'PHONE'))];
  const ids = (search: Parameters<typeof filterFiles>[1]) => filterFiles(files, search, TZ).map((f) => f.filename);
  it('finds a file by its name, what was read or who is suggested', () => {
    expect(ids({ q: 'books' })).toEqual(['file-1.jpg']);
    expect(ids({ q: 'gulf' })).toEqual(['file-3.jpg']);
    expect(ids({ q: 'file-2' })).toEqual(['file-2.jpg']);
  });
  it('narrows by where it came from and the day it arrived on the business’s own calendar', () => {
    expect(ids({ source: 'EMAIL' })).toEqual(['file-1.jpg']);
    expect(ids({ from: '2026-12-21' })).toEqual(['file-2.jpg']);
    expect(ids({ to: '2026-12-20' })).toEqual(['file-1.jpg', 'file-3.jpg']);
  });
});

describe('suggestions', () => {
  const customer = file(1, suggests('CUSTOMER', 'c', 'Nour', 'TAX_NUMBER'));
  const business = file(2, suggests('BUSINESS', 'b', 'Studio', 'FILED_THERE'));
  it('accepts each for what it is, and leaves a file with none alone', () => {
    const batch = acceptBatch([customer, business, file(3)]);
    expect(batch.assign).toEqual([{ file: customer, to: { kind: 'CUSTOMER', id: 'c' } }]);
    expect(batch.move).toEqual([{ file: business, profileId: 'b' }]);
  });
  it('is not offered where the person can’t act on it, or while the file is being read', () => {
    expect(usableSuggestion({ ...customer, can: { ...customer.can, customer: false } })).toBeNull();
    expect(usableSuggestion({ ...customer, readState: 'READING' })).toBeNull();
  });
});

describe('many files', () => {
  it('offers only what can be done with every one', () => {
    const plain = file(2, { id: `file:${FILE_ID(2)}`, opens: { kind: 'FILE', id: FILE_ID(2) }, can: { customer: true, supplier: false, addNew: false, move: false } });
    expect(sharedAbilities([file(1), plain])).toEqual({ customer: true, supplier: false, addNew: false, move: false });
    expect(sharedAbilities([])).toEqual({ customer: false, supplier: false, addNew: false, move: false });
  });
  it('lists the suggested business first, and an invoice only where invoices are taken', () => {
    const list = listOf([], [{ id: 'a', name: 'A', takesInvoices: false }, { id: 'b', name: 'B', takesInvoices: true }]);
    expect(moveTargets(list, [file(1, suggests('BUSINESS', 'b', 'B', 'FILED_THERE'))]).map((p) => p.id)).toEqual(['b', 'a']);
    expect(moveTargets(list, [file(1, { opens: { kind: 'INVOICE_COPY', id: FILE_ID(1) } })]).map((p) => p.id)).toEqual(['b']);
  });
  it('starts someone new from what all of them say', () => {
    const read = { ...file(1).read, party: 'Paz', phone: '04' };
    expect(readParty([file(1, { read }), file(2, { read: { ...read, phone: '05' } })])).toEqual({ name: 'Paz', taxNumber: '', phone: '' });
  });
});

it('says why a file stayed', () => {
  expect(refusalKey({ reason: 'REFUSED', code: 'PERIOD_CLOSED' })).toBe('hosted.cheques.errors.periodClosed');
  expect(refusalKey({ reason: 'REFUSED', code: 'TAX_ID_INVALID' })).toBe('hosted.invoices.refusal.TAX_ID_INVALID');
  expect(refusalKey({ reason: 'STILL_READING', code: null })).toBe('hosted.review.chip.reading');
  expect(refusalKey({ reason: 'CHANGED', code: null })).toBe('hosted.receipts.move.errors.gone');
  expect(refusalKey({ reason: 'REFUSED', code: 'ELSE' })).toBe('hosted.review.failed');
});
