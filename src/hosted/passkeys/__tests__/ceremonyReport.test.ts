import { describe, expect, it } from 'vitest';
import { failureReason } from '../ceremonyReport';

/** BAR-77: the portal's failure codes as the contract's four reasons. */
describe('failureReason', () => {
  it.each([
    ['PASSKEY_REFUSED', 'refused'],
    ['CHALLENGE_INVALID', 'refused'],
    ['InvalidStateError', 'refused'],
    ['Timeout', 'timeout'],
    ['NETWORK', 'network'],
    ['HTTP_502', 'other'],
    ['SecurityError', 'other'],
  ])('%s is %s', (code, reason) => {
    expect(failureReason(code)).toBe(reason);
  });
});
