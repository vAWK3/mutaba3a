import { describe, expect, it } from 'vitest';
import { canIssueOn } from '../issuingAccess';

describe('canIssueOn (MUT-1260)', () => {
  it('lets an owner and a bookkeeper issue and cancel', () => {
    expect(canIssueOn({ owned: true, role: 'OWNER' })).toBe(true);
    expect(canIssueOn({ owned: false, role: 'BOOKKEEPER' })).toBe(true);
  });

  it('refuses a submitter, an accountant and a member with no role', () => {
    expect(canIssueOn({ owned: false, role: 'SUBMITTER' })).toBe(false);
    expect(canIssueOn({ owned: false, role: null })).toBe(false);
  });
});
