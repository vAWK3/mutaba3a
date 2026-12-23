import { describe, expect, it } from 'vitest';
import { joinCensus, type MalafatCensus, type MalafatUser } from '../census/join.js';
import type { Mtb3aCensus, Mtb3aPerson } from '../census/mtb3a.js';

const NOW = new Date('2026-12-19T00:00:00Z');
const person = (over: Partial<Mtb3aPerson> & { userId: string; email: string }): Mtb3aPerson => ({ status: 'ACTIVE', emailVerified: true, hasPassword: true, passwordChosen: true, signedUpVia: null, isOperator: false, lastSignInAt: null, passkeys: 0, twoFactor: null, ...over });
const muser = (over: Partial<MalafatUser> & { userId: string; email: string }): MalafatUser => ({ tenantId: 'sader', role: 'PARTNER', isActive: true, isReadOnly: false, hasFirebaseUid: true, mfaEnabled: false, totp: false, emailOtp: false, hybrid: false, passkeys: 0, ...over });

function fixture(): { mtb3a: Mtb3aCensus; malafat: MalafatCensus } {
  const mtb3a: Mtb3aCensus = {
    source: 'mtb3a', generatedAt: '2026-12-19T00:00:00.000Z',
    people: [
      person({ userId: 'sader', email: 'sader@basel.ps', passkeys: 1 }),
      person({ userId: 'ann', email: 'ann@firm.com' }),
      person({ userId: 'bob', email: 'bob@firm.com', emailVerified: false }),
      person({ userId: 'cy', email: 'cy@other.com' }),
    ],
    orgs: [
      { organizationId: 'o-sader', profileType: 'BUSINESS', ownerUserId: 'sader', personalOwnerUserId: null, memberSynced: false, firmEnabled: true },
      { organizationId: 'o-two', profileType: 'BUSINESS', ownerUserId: 'ann', personalOwnerUserId: null, memberSynced: true, firmEnabled: true },
      { organizationId: 'o-p', profileType: 'PERSONAL', ownerUserId: 'cy', personalOwnerUserId: null, memberSynced: false, firmEnabled: false },
    ],
    memberships: [
      { userId: 'sader', organizationId: 'o-sader', role: 'OWNER' },
      { userId: 'ann', organizationId: 'o-two', role: 'OWNER' },
      { userId: 'bob', organizationId: 'o-two', role: 'OWNER' },
      { userId: 'cy', organizationId: 'o-p', role: 'OWNER' },
    ],
    invitations: [
      { organizationId: 'o-two', email: 'd@x.com', role: 'SUBMITTER', expiresAt: '2026-12-25T00:00:00.000Z' },
      { organizationId: 'o-two', email: 'e@x.com', role: 'SUBMITTER', expiresAt: '2026-12-01T00:00:00.000Z' },
    ],
    seats: [
      { tenantId: 'firm', organizationId: 'o-two', email: 'ann.work@firm.com', malafatRole: 'PARTNER', userId: 'ann', linkedAt: '2026-12-02T00:00:00.000Z', removedAt: null },
      { tenantId: 'firm', organizationId: 'o-two', email: 'pending@firm.com', malafatRole: 'INTERN', userId: null, linkedAt: null, removedAt: null },
    ],
  };
  const malafat: MalafatCensus = {
    source: 'malafat', generatedAt: '2026-12-19T00:00:00.000Z', tenants: ['sader', 'firm'],
    users: [
      muser({ userId: 'm1', email: 'basel@sader-law.com', passkeys: 0, mfaEnabled: true, totp: true }),
      muser({ userId: 'm2', email: 'Ann@Firm.com', tenantId: 'firm' }),
      muser({ userId: 'm3', email: 'ann@firm.com', tenantId: 'sader', role: 'ASSOCIATE' }),
      muser({ userId: 'm4', email: 'bob@firm.com', tenantId: 'firm', role: 'OFFICE_ADMIN', passkeys: 1 }),
      muser({ userId: 'm5', email: 'ghost@firm.com', tenantId: 'firm', hasFirebaseUid: false, hybrid: true }),
    ],
  };
  return { mtb3a, malafat };
}

describe('joinCensus', () => {
  const { report, detail } = joinCensus(fixture().mtb3a, fixture().malafat, NOW);

  it('should count MTB3A people, verification, passkeys and businesses', () => {
    expect(report.mtb3a).toMatchObject({ people: 4, emailVerified: 3, emailNotVerified: 1, passkeyHolders: 1, businessesWithTwoOrMoreOwners: 1, businessesWithMemberSync: 1, livePendingInvitations: 1, expiredPendingInvitations: 1 });
    expect(report.mtb3a.profiles).toEqual({ BUSINESS: 2, PERSONAL: 1 });
    expect(report.mtb3a.malafatSeats).toEqual({ total: 2, linked: 1, pending: 1, removed: 0, tenantsBound: 1 });
  });

  it('should join Malafat users to MTB3A by normalised email and split by verification', () => {
    expect(report.overlap).toMatchObject({ malafatUsersWithSameEmailInMtb3a: 3, ofThoseMtb3aEmailVerified: 2, ofThoseMtb3aEmailNotVerified: 1, malafatUsersWithNoMtb3aAccount: 2 });
  });

  it('should flag the same email in two firms and a linked pair with different emails', () => {
    expect(report.malafat.sameEmailInTwoFirms).toBe(1);
    expect(detail.sameEmailInTwoFirms[0]).toMatchObject({ email: 'ann@firm.com', tenants: ['firm', 'sader'] });
    expect(report.overlap.linkedPairsWithDifferentEmails).toBe(1);
    expect(detail.differentEmailPairs[0]).toMatchObject({ malafatEmail: 'ann.work@firm.com', mtb3aEmail: 'ann@firm.com' });
  });

  it('should say who holds passkeys and whether only Sader does', () => {
    expect(report.passkeys).toMatchObject({ holdersTotal: 2, holdersOutsideSader: 1, onlySaderHoldsPasskeys: false });
  });

  it('should describe Sader: the hand-made MTB3A owner account versus the Malafat email, without linking them', () => {
    expect(report.sader).toMatchObject({ mtb3aAccountFound: true, mtb3aOwnerOfProfiles: 1, malafatAccountFound: true, malafatSeatLinkedToMtb3aAccount: false, malafatEmailHasItsOwnMtb3aAccount: false, mtb3aMembershipsOfTheAccount: 1 });
  });

  it('should keep personal data out of the report and put it in the detail', () => {
    const text = JSON.stringify(report);
    expect(text).not.toMatch(/@/);
    expect(JSON.stringify(detail)).toContain('ann@firm.com');
  });

  it('should cope with empty files', () => {
    const empty = joinCensus({ source: 'mtb3a', generatedAt: '', people: [], orgs: [], memberships: [], invitations: [], seats: [] }, { source: 'malafat', generatedAt: '', tenants: [], users: [] }, NOW);
    expect(empty.report.mtb3a.people).toBe(0);
    expect(empty.report.sader.mtb3aAccountFound).toBe(false);
    expect(empty.report.passkeys.onlySaderHoldsPasskeys).toBe(true);
  });
});
