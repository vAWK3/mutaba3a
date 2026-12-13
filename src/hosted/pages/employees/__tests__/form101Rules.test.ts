import { describe, expect, it } from 'vitest';
import { ApiError } from '../../../api/client';
import { defaultTaxYear, form101LinkUrl, form101StateOf, oldestFirst, parseReviewKey, reviewKeyOf, signRefusalOf, signedFileProblem } from '../form101Rules';

/** MUT-1905: the employer's Form 101 as pure rules. */
const v = (over: Record<string, unknown>) => ({ id: 'x', taxYear: 2027, versionNo: 1, status: 'DRAFT', lockedAt: null, acceptedAt: null, rejectedAt: null, rejectedReason: null, signedAt: null, signatureMethod: null, ...over }) as never;
const JAN = new Date(2027, 0, 20);

describe('the year\'s state', () => {
  it('shows nothing for an accepted year, and nothing for a form waiting in the group', () => {
    expect(form101StateOf([v({ status: 'ACCEPTED' })], 2027, false, JAN)).toBe('ok');
    expect(form101StateOf([v({ status: 'EMPLOYEE_SIGNED' })], 2027, true, JAN)).toBe('waiting');
  });
  it('is a problem when rejected, when there is no form at all, and when the year has begun with none accepted', () => {
    expect(form101StateOf([v({ status: 'REJECTED' })], 2027, false, JAN)).toBe('rejected');
    expect(form101StateOf([], 2027, false, JAN)).toBe('missing');
    expect(form101StateOf([v({ status: 'DRAFT' })], 2027, true, JAN)).toBe('defective');
  });
  it('is fine while a year that has not begun waits', () => {
    expect(form101StateOf([], 2027, false, new Date(2026, 11, 13))).toBe('ok');
  });
  it('an accepted older version keeps the year fine after a newer one is rejected', () => {
    expect(form101StateOf([v({ status: 'ACCEPTED', versionNo: 1 }), v({ status: 'REJECTED', versionNo: 2 })], 2027, false, JAN)).toBe('ok');
  });
});

describe('the invitation and the review key', () => {
  it('defaults to next year in December and this year otherwise', () => {
    expect(defaultTaxYear(new Date(2026, 11, 13))).toBe(2027);
    expect(defaultTaxYear(new Date(2027, 2, 1))).toBe(2027);
  });
  it('puts the token in the fragment only', () => {
    expect(form101LinkUrl('https://app.example', 'T')).toBe('https://app.example/101#T');
  });
  it('round-trips the review key and refuses anything else', () => {
    const e = '11111111-1111-4111-8111-111111111111';
    const ver = '22222222-2222-4222-8222-222222222222';
    expect(parseReviewKey(reviewKeyOf(e, ver))).toEqual({ employeeId: e, versionId: ver });
    expect(parseReviewKey('nope')).toBeNull();
  });
  it('keeps the waiting forms oldest first', () => {
    expect(oldestFirst([{ lockedAt: '2027-01-03' }, { lockedAt: '2027-01-01' }]).map((i) => i.lockedAt)).toEqual(['2027-01-01', '2027-01-03']);
  });
});

describe('a signed file', () => {
  const refusal = (reason: string) => signRefusalOf(new ApiError(422, 'VALIDATION_FAILED', 'x', { reason }));
  it('reads each refusal as its own line', () => {
    expect(refusal('F101_WRONG_FILE')).toBe('wrongFile');
    expect(refusal('F101_NO_SIGNATURE')).toBe('noSignature');
    expect(refusal('F101_UNTRUSTED_CERT')).toBe('noSignature');
    expect(refusal('F101_CERT_EXPIRED')).toBe('expired');
    expect(refusal('F101_MODIFIED')).toBe('altered');
    expect(signRefusalOf(new ApiError(0, 'NETWORK', 'x'))).toBe('offline');
    expect(signRefusalOf(new Error('x'))).toBe('failed');
  });
  it('refuses a non-PDF or an over-large file before sending', () => {
    expect(signedFileProblem({ type: 'text/plain', name: 'a.txt', size: 1 })).toBe('notPdf');
    expect(signedFileProblem({ type: 'application/pdf', name: 'a.pdf', size: 16 * 1024 * 1024 })).toBe('tooLarge');
    expect(signedFileProblem({ type: 'application/pdf', name: 'a.pdf', size: 10 })).toBeNull();
  });
});
