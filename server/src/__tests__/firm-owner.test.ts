import { describe, expect, it } from 'vitest';
import { firmOwnerAudit, isUncreatedFirm, rankFirmOwners, settledFirmOwner, type FirmOwnerCandidate } from '../firm-owner.js';

/** MUT-2651 (ADR-792): who owns a firm nobody created. */

const person = (userId: string, role: FirmOwnerCandidate['role'], day: number, over: Partial<FirmOwnerCandidate> = {}): FirmOwnerCandidate => ({
  userId,
  role,
  status: 'ACTIVE',
  closing: false,
  userCreatedAt: new Date(Date.UTC(2026, 0, day)),
  ...over,
});

describe('rankFirmOwners', () => {
  it('puts partners first, then active accounts, then the earliest-created, then the id', () => {
    const people = [
      person('intern', 'SUBMITTER', 1),
      person('leaving', 'OWNER', 2, { closing: true }),
      person('suspended', 'OWNER', 3, { status: 'DISABLED' }),
      person('later', 'OWNER', 9),
      person('b', 'OWNER', 5),
      person('a', 'OWNER', 5),
    ];
    expect(rankFirmOwners(people).map((p) => p.userId)).toEqual(['a', 'b', 'later', 'leaving', 'suspended', 'intern']);
  });
});

describe('settledFirmOwner', () => {
  const members = [person('clerk', 'SUBMITTER', 1), person('second', 'OWNER', 5), person('first', 'OWNER', 3)];

  it('keeps a named partner, even one who is not the earliest', () => {
    expect(settledFirmOwner('second', members)).toBe('second');
  });
  it('names the earliest partner when nobody is named or the named one left', () => {
    expect(settledFirmOwner(null, members)).toBe('first');
    expect(settledFirmOwner('gone', members)).toBe('first');
  });
  it('moves from a non-partner once the firm has a partner, and stays with one while it has none', () => {
    expect(settledFirmOwner('clerk', members)).toBe('first');
    expect(settledFirmOwner('clerk', [members[0]!, person('other', 'BOOKKEEPER', 2)])).toBe('clerk');
  });
  it('is null when nobody is left', () => {
    expect(settledFirmOwner('first', [])).toBeNull();
  });
});

describe('isUncreatedFirm and the audit row', () => {
  it('is a firm only when no person created it', () => {
    expect(isUncreatedFirm({ ownerUserId: null, personalOwnerUserId: null })).toBe(true);
    expect(isUncreatedFirm({ ownerUserId: 'u', personalOwnerUserId: null })).toBe(false);
    expect(isUncreatedFirm({ ownerUserId: null, personalOwnerUserId: 'u' })).toBe(false);
  });
  it('says a move apart from a first assignment', () => {
    expect(firmOwnerAudit('org', 'u2', 'owner_left', 'u1')).toMatchObject({ action: 'organization.owner_transferred', actorType: 'SYSTEM', metadata: { toUserId: 'u2', fromUserId: 'u1', reason: 'owner_left' } });
    expect(firmOwnerAudit('org', 'u1', 'had_none')).toMatchObject({ action: 'organization.owner_assigned', metadata: { toUserId: 'u1', reason: 'had_none' } });
  });
});
