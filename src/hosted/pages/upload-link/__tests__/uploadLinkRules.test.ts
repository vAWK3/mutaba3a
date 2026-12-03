import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api/client';
import { askOrder, guestFileProblem, isDeadLink, isItemClosed, mimeOf, nextItem, progressOf, type GuestItem } from '../uploadLinkRules';

const item = (key: string, required: boolean, status: 'PENDING' | 'DONE' = 'PENDING'): GuestItem => ({ key, group: 'START', required, names: { ar: key, en: key, he: key }, status });

describe('what the page asks for (MUT-998)', () => {
  const items = [item('a', false), item('b', true), item('c', true, 'DONE'), item('d', true)];
  it('asks the open items, required first, in the server\'s order', () => {
    expect(askOrder(items).map((i) => i.key)).toEqual(['b', 'd', 'a']);
  });
  it('moves past what this visit settled and ends with null', () => {
    expect(nextItem(items, new Set())?.key).toBe('b');
    expect(nextItem(items, new Set(['b']))?.key).toBe('d');
    expect(nextItem(items, new Set(['b', 'd', 'a']))).toBeNull();
  });
  it('counts the place among what is asked', () => {
    expect(progressOf(items, new Set())).toEqual({ n: 1, total: 3 });
    expect(progressOf(items, new Set(['b', 'd']))).toEqual({ n: 3, total: 3 });
    expect(progressOf([item('x', true, 'DONE')], new Set())).toEqual({ n: 0, total: 0 });
  });
});

describe('refusals and files', () => {
  it('treats 404 and 410 as a dead link, and only an ITEM_CLOSED 409 as a closed item', () => {
    expect(isDeadLink(new ApiError(404, 'NOT_FOUND' as never, 'x'))).toBe(true);
    expect(isDeadLink(new ApiError(410, 'GONE' as never, 'x'))).toBe(true);
    expect(isDeadLink(new ApiError(0, 'NETWORK', 'x'))).toBe(false);
    expect(isItemClosed(new ApiError(409, 'CONFLICT', 'x', { reason: 'ITEM_CLOSED' }))).toBe(true);
    expect(isItemClosed(new ApiError(409, 'CONFLICT', 'x', { reason: 'OTHER' }))).toBe(false);
  });
  it('names a typeless phone photo by its extension', () => {
    expect(mimeOf({ type: '', name: 'IMG_1.HEIC' })).toBe('image/heic');
    expect(mimeOf({ type: 'image/heif', name: 'x' })).toBe('image/heic');
    expect(mimeOf({ type: '', name: 'a.JPG' })).toBe('image/jpeg');
    expect(mimeOf({ type: '', name: 'a.bin' })).toBe('');
  });
  it('accepts PDF, JPEG, PNG and HEIC up to 15 MB only', () => {
    expect(guestFileProblem({ type: 'application/pdf', name: 'a.pdf', size: 1 })).toBeNull();
    expect(guestFileProblem({ type: '', name: 'a.heic', size: 1 })).toBeNull();
    expect(guestFileProblem({ type: 'text/plain', name: 'a.txt', size: 1 })).toBe('type');
    expect(guestFileProblem({ type: 'image/png', name: 'a.png', size: 16 * 1024 * 1024 })).toBe('size');
  });
});
