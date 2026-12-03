import { describe, expect, it } from 'vitest';
import { ApiError } from '../../errors.js';
import { refusalFragment, safeReturnTo } from '../return-to.js';

/** MUT-578 (ADR-248): a refused form post returns to the portal page it came from; only a same-origin portal path is trusted. */
describe('safeReturnTo (MUT-578)', () => {
  it.each(['/share', '/share/abc?x=1', '/client-books', '/client-books/p_1', '/p/p_1/owed', '/p/p_1/reports?month=2026-11'])('accepts %s', (path) => {
    expect(safeReturnTo(path)).toBe(path);
  });

  it.each([
    ['nothing', undefined],
    ['empty', ''],
    ['an absolute url', 'https://evil.com/share'],
    ['a protocol-relative url', '//evil.com'],
    ['a backslash host', '/\\evil.com'],
    ['a scheme after the slash', '/share:evil'],
    ['a scheme before it', 'javascript:alert(1)'],
    ['a path outside the portal pages', '/settings'],
    ['a lookalike prefix', '/sharex'],
    ['a lookalike prefix with books', '/client-bookshelf'],
    ['a prefix of /p/', '/pay'],
    ['a control character', '/share\n/x'],
    ['a space', '/share /x'],
    ['a tab', '/share\t'],
    ['a fragment (the server sets its own)', '/share#x'],
    ['over 512 characters', `/share/${'a'.repeat(512)}`],
  ])('refuses %s', (_name, value) => {
    expect(safeReturnTo(value as string | undefined)).toBeNull();
  });

  it('accepts exactly 512 characters', () => {
    const path = `/share/${'a'.repeat(505)}`;
    expect(path).toHaveLength(512);
    expect(safeReturnTo(path)).toBe(path);
  });
});

describe('refusalFragment (MUT-578)', () => {
  it('404 is UNAVAILABLE', () => {
    expect(refusalFragment(new ApiError('NOT_FOUND', 'x', { reason: 'DOWNLOAD_UNAVAILABLE' }))).toBe('download-error=UNAVAILABLE');
  });

  it('429 is BUSY with the retry in whole minutes, at least one', () => {
    expect(refusalFragment(new ApiError('RATE_LIMITED', 'x', { retryAfterSeconds: 15 }))).toBe('download-error=BUSY&retry=1');
    expect(refusalFragment(new ApiError('RATE_LIMITED', 'x', { retryAfterSeconds: 61 }))).toBe('download-error=BUSY&retry=2');
    expect(refusalFragment(new ApiError('RATE_LIMITED', 'x'))).toBe('download-error=BUSY&retry=1');
  });

  it('anything else is FAILED', () => {
    expect(refusalFragment(new ApiError('ATTACHMENTS_NOT_CONFIGURED', 'x'))).toBe('download-error=FAILED');
    expect(refusalFragment(new ApiError('VALIDATION_FAILED', 'x'))).toBe('download-error=FAILED');
  });
});
