import { describe, expect, it } from 'vitest';
import { handoverRefusal, handoverRequestRefusal, ownerTransferredAudit, type HandoverFacts } from '../co-owners.js';
import { REVIEWERS_PROFILE_ID } from '../reviewers.js';

/** MUT-834: the handover rules both stores share (AC1, AC2). */
const profile = { id: '00000000-0000-4000-8000-0000000000aa', ownerUserId: 'basel', personalOwnerUserId: null, profileType: 'BUSINESS' as const, memberSyncAt: null };
const facts = (over: Partial<HandoverFacts> = {}): HandoverFacts => ({ organization: profile, fromUserId: 'basel', toUserId: 'lina', toRole: 'OWNER', toOwnedCount: 1, maxOwnedProfiles: 6, businessCap: null, ...over });

describe('handoverRefusal', () => {
  it('allows the main owner to hand over to a co-owner with room', () => {
    expect(handoverRefusal(facts())).toBeNull();
    expect(handoverRefusal(facts({ fromUserId: null }))).toBeNull();
  });

  it.each([
    ['a Malafat-synced firm', facts({ organization: { ...profile, memberSyncAt: new Date() } }), 'managed_in_malafat'],
    ['a personal profile', facts({ organization: { ...profile, personalOwnerUserId: 'basel' } }), 'not_co_ownable'],
    ['a Personal-type profile', facts({ organization: { ...profile, profileType: 'PERSONAL' } }), 'not_co_ownable'],
    ['an operator firm (no creator)', facts({ organization: { ...profile, ownerUserId: null } }), 'not_co_ownable'],
    ['someone other than the main owner', facts({ fromUserId: 'lina' }), 'not_creator'],
    ['a member who is not an owner', facts({ toRole: 'BOOKKEEPER' }), 'not_co_owner'],
    ['a stranger', facts({ toRole: null }), 'not_co_owner'],
    ['the main owner themselves', facts({ toUserId: 'basel' }), 'not_co_owner'],
  ] as const)('refuses %s', (_label, input, kind) => {
    expect(handoverRefusal(input)?.kind).toBe(kind);
  });

  it('checks owned profiles and the business cap at the boundary', () => {
    expect(handoverRefusal(facts({ toOwnedCount: 5 }))).toBeNull();
    expect(handoverRefusal(facts({ toOwnedCount: 6 }))).toEqual({ kind: 'profile_limit', count: 6, limit: 6 });
    expect(handoverRefusal(facts({ toOwnedCount: 1, businessCap: 1 }))).toBeNull();
    expect(handoverRefusal(facts({ toOwnedCount: 2, businessCap: 1 }))).toEqual({ kind: 'plan_limit', used: 1, cap: 1 });
    expect(handoverRefusal(facts({ toOwnedCount: 1, businessCap: 0 }))).toEqual({ kind: 'plan_limit', used: 0, cap: 0 });
  });
});

describe('handoverRequestRefusal', () => {
  const base = { organization: profile, actorId: 'basel', toUserId: 'lina', toRole: 'OWNER' as const, pending: false };
  it('allows the main owner one pending request at a time, to a co-owner', () => {
    expect(handoverRequestRefusal(base)).toBeNull();
    expect(handoverRequestRefusal({ ...base, pending: true })).toEqual({ kind: 'handover_pending' });
    expect(handoverRequestRefusal({ ...base, actorId: 'lina' })).toEqual({ kind: 'not_creator' });
    expect(handoverRequestRefusal({ ...base, toRole: null })).toEqual({ kind: 'not_co_owner' });
  });
});

describe('the store reviewers’ business (MUT-2860)', () => {
  const reviewers = { ...profile, id: REVIEWERS_PROFILE_ID };

  it('is never handed over: by the operator, by the main owner’s request or by a co-owner’s accept', () => {
    expect(handoverRefusal(facts({ organization: reviewers }))).toEqual({ kind: 'reviewers_business' });
    expect(handoverRefusal(facts({ organization: reviewers, fromUserId: null }))).toEqual({ kind: 'reviewers_business' });
    expect(handoverRequestRefusal({ organization: reviewers, actorId: 'basel', toUserId: 'lina', toRole: 'OWNER', pending: false })).toEqual({ kind: 'reviewers_business' });
  });
});

describe('ownerTransferredAudit', () => {
  it('names both people and the reason (AC6)', () => {
    expect(ownerTransferredAudit('org', 'basel', 'lina', 'handover', { actorType: 'USER', actorId: 'lina', requestId: 'r' })).toMatchObject({
      action: 'organization.owner_transferred',
      entityType: 'organization',
      entityId: 'org',
      metadata: { fromUserId: 'basel', toUserId: 'lina', reason: 'handover' },
    });
  });
});
