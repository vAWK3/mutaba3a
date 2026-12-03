import { describe, expect, it } from 'vitest';
import {
  holdsSeat,
  isInvitedAddress,
  OWNER_INVITE_TTL_MS,
  ownerCapOf,
  ownerInviteAudit,
  ownerInviteRefusal,
  ownerInviteStateOf,
  ownerInvitesOf,
  ownerInviteUrl,
  seatsUsed,
  unusableReasonOf,
  type OwnerInviteFacts,
} from '../co-owner-invites.js';
import { MAX_PROFILE_OWNERS } from '../co-owners.js';
import type { OwnerInviteRecord } from '../repositories/ports.js';

/** MUT-1098 (ADR-387): the pure owner-invite rules both stores share. */

const AT = new Date('2026-12-03T09:00:00Z');
const CREATOR = '00000000-0000-4000-8000-000000000001';
const PARTNER = '00000000-0000-4000-8000-000000000002';
const business = { ownerUserId: CREATOR, personalOwnerUserId: null, profileType: 'BUSINESS' as const, memberSyncAt: null };

let seq = 0;
function invite(overrides: Partial<OwnerInviteRecord> = {}): OwnerInviteRecord {
  seq += 1;
  return {
    id: `00000000-0000-4000-9000-${String(seq).padStart(12, '0')}`,
    organizationId: 'org-1',
    kind: 'CO_OWNER',
    inviteEmail: `partner${seq}@studio.ps`,
    locale: 'ar',
    invitedByUserId: CREATOR,
    targetUserId: null,
    status: 'PENDING',
    tokenDigest: `digest-${seq}`,
    expiresAt: new Date(AT.getTime() + OWNER_INVITE_TTL_MS),
    acceptedUserId: null,
    endedAt: null,
    dismissedAt: null,
    createdAt: new Date(AT.getTime() - seq * 1000),
    ...overrides,
  };
}

const facts = (overrides: Partial<OwnerInviteFacts> = {}): OwnerInviteFacts => ({
  organization: business,
  actorId: CREATOR,
  actorEmail: 'basel@studio.ps',
  inviteEmail: 'lina@studio.ps',
  invitee: null,
  ownerCount: 1,
  invites: [],
  at: AT,
  ...overrides,
});

describe('ownerInviteRefusal (AC1–AC3)', () => {
  it('lets the main owner of a Business profile invite a new address', () => {
    expect(ownerInviteRefusal(facts())).toBeNull();
  });

  it('only the main owner invites: a co-owner is refused NOT_CREATOR', () => {
    expect(ownerInviteRefusal(facts({ actorId: PARTNER }))).toEqual({ kind: 'not_creator' });
  });

  it('refuses the built-in personal profile, a Personal-type profile, a firm and a Malafat-synced firm', () => {
    expect(ownerInviteRefusal(facts({ organization: { ...business, personalOwnerUserId: CREATOR } }))).toEqual({ kind: 'personal_profile' });
    expect(ownerInviteRefusal(facts({ organization: { ...business, profileType: 'PERSONAL' } }))).toEqual({ kind: 'not_business' });
    expect(ownerInviteRefusal(facts({ organization: { ...business, ownerUserId: null } }))).toEqual({ kind: 'not_co_ownable' });
    expect(ownerInviteRefusal(facts({ organization: { ...business, memberSyncAt: AT } }))).toEqual({ kind: 'managed_in_malafat' });
  });

  it('refuses your own address, however it is typed', () => {
    expect(ownerInviteRefusal(facts({ inviteEmail: ' Basel@Studio.PS ' }))).toEqual({ kind: 'self_invite' });
  });

  it('refuses an owner, a member with another role and a disabled account', () => {
    expect(ownerInviteRefusal(facts({ invitee: { id: PARTNER, status: 'ACTIVE', role: 'OWNER' } }))).toEqual({ kind: 'already_owner' });
    expect(ownerInviteRefusal(facts({ invitee: { id: PARTNER, status: 'ACTIVE', role: 'BOOKKEEPER' } }))).toEqual({ kind: 'role_conflict', role: 'BOOKKEEPER' });
    expect(ownerInviteRefusal(facts({ invitee: { id: PARTNER, status: 'DISABLED', role: null } }))).toEqual({ kind: 'user_disabled' });
    expect(ownerInviteRefusal(facts({ invitee: { id: PARTNER, status: 'ACTIVE', role: null } }))).toBeNull();
  });

  it('refuses an address with a live invite, but not one whose invite expired, was declined or cancelled', () => {
    const live = invite({ inviteEmail: 'lina@studio.ps' });
    expect(ownerInviteRefusal(facts({ invites: [live] }))).toEqual({ kind: 'already_invited' });
    for (const ended of [
      invite({ inviteEmail: 'lina@studio.ps', expiresAt: AT }),
      invite({ inviteEmail: 'lina@studio.ps', status: 'DECLINED' }),
      invite({ inviteEmail: 'lina@studio.ps', status: 'CANCELLED' }),
    ]) {
      expect(ownerInviteRefusal(facts({ invites: [ended] }))).toBeNull();
    }
  });

  describe('seats at the boundary (AC2, AC10)', () => {
    const cap = MAX_PROFILE_OWNERS;
    // owners + pending: below the cap passes, at or above it refuses OWNER_LIMIT.
    const cases: Array<[owners: number, pending: number, refused: boolean]> = [];
    for (const pending of [0, 1, 2]) for (const owners of [cap - 1 - pending, cap - pending, cap + 1 - pending]) if (owners >= 1) cases.push([owners, pending, owners + pending >= cap]);

    it.each(cases)('%i owners + %i pending', (owners, pending, refused) => {
      const invites = Array.from({ length: pending }, () => invite());
      const result = ownerInviteRefusal(facts({ ownerCount: owners, invites }));
      expect(result).toEqual(refused ? { kind: 'limit', count: owners + pending, limit: cap } : null);
    });

    it('an expired, declined, cancelled or accepted invite holds no seat', () => {
      const free = [invite({ expiresAt: AT }), invite({ status: 'DECLINED' }), invite({ status: 'CANCELLED' }), invite({ status: 'ACCEPTED' })];
      expect(ownerInviteRefusal(facts({ ownerCount: cap - 1, invites: free }))).toBeNull();
      expect(seatsUsed(cap - 1, free, AT)).toBe(cap - 1);
    });

    it('a HANDOVER invite (MUT-834) holds no owner seat', () => {
      expect(holdsSeat(invite({ kind: 'HANDOVER' }), AT)).toBe(false);
    });

    it('the cap comes from ownerCapOf, the one place MUT-704 changes', () => {
      expect(ownerCapOf(business)).toBe(MAX_PROFILE_OWNERS);
    });
  });
});

describe('listing (ux A1)', () => {
  it('shows pending, declined and ended (expired) rows; hides accepted, cancelled and dismissed ones', () => {
    expect(ownerInviteStateOf(invite(), AT)).toBe('pending');
    expect(ownerInviteStateOf(invite({ status: 'DECLINED' }), AT)).toBe('declined');
    expect(ownerInviteStateOf(invite({ expiresAt: AT }), AT)).toBe('ended');
    expect(ownerInviteStateOf(invite({ status: 'ACCEPTED' }), AT)).toBeNull();
    expect(ownerInviteStateOf(invite({ status: 'CANCELLED' }), AT)).toBeNull();
    expect(ownerInviteStateOf(invite({ status: 'DECLINED', dismissedAt: AT }), AT)).toBeNull();
  });

  it('lists one profile’s rows oldest first, without the token or the inviter', () => {
    const older = invite({ createdAt: new Date(AT.getTime() - 60_000) });
    const newer = invite({ createdAt: new Date(AT.getTime() - 1_000), status: 'DECLINED' });
    const elsewhere = invite({ organizationId: 'org-2' });
    const rows = ownerInvitesOf('org-1', [newer, elsewhere, older, invite({ status: 'CANCELLED' })], AT);
    expect(rows.map((r) => [r.id, r.state])).toEqual([
      [older.id, 'pending'],
      [newer.id, 'declined'],
    ]);
    expect(Object.keys(rows[0]!).sort()).toEqual(['email', 'expiresAt', 'id', 'invitedAt', 'kind', 'state', 'targetUserId']);
  });
});

describe('a link that can’t be used says why (AC6)', () => {
  it('names each end state', () => {
    expect(unusableReasonOf(null, AT)).toBe('not_found');
    expect(unusableReasonOf(invite({ status: 'ACCEPTED' }), AT)).toBe('used');
    expect(unusableReasonOf(invite({ status: 'CANCELLED' }), AT)).toBe('cancelled');
    expect(unusableReasonOf(invite({ status: 'DECLINED' }), AT)).toBe('declined');
    expect(unusableReasonOf(invite({ expiresAt: AT }), AT)).toBe('expired');
    expect(unusableReasonOf(invite(), AT)).toBeNull();
  });

  it('expires exactly 14 days after it was sent', () => {
    const sent = invite({ expiresAt: new Date(AT.getTime() + OWNER_INVITE_TTL_MS) });
    expect(unusableReasonOf(sent, new Date(AT.getTime() + OWNER_INVITE_TTL_MS - 1))).toBeNull();
    expect(unusableReasonOf(sent, new Date(AT.getTime() + OWNER_INVITE_TTL_MS))).toBe('expired');
  });
});

describe('helpers', () => {
  it('accepts only the exact invited address (no colleague-domain rule, T3)', () => {
    expect(isInvitedAddress(' Lina@Studio.ps', 'lina@studio.ps')).toBe(true);
    expect(isInvitedAddress('omar@studio.ps', 'lina@studio.ps')).toBe(false);
  });

  it('puts the token in the link’s fragment', () => {
    expect(ownerInviteUrl('https://app.example.test/', 'tok_ABC')).toBe('https://app.example.test/owner-invite#tok_ABC');
  });

  it('audits by invite id, never the address', () => {
    const row = invite();
    const audit = ownerInviteAudit(row, 'owner_invite.invited', CREATOR, 'req-1');
    expect(audit).toEqual({ organizationId: 'org-1', actorType: 'USER', actorId: CREATOR, action: 'owner_invite.invited', entityType: 'owner_invite', entityId: row.id, metadata: { kind: 'CO_OWNER' }, requestId: 'req-1' });
    expect(JSON.stringify(audit)).not.toContain(row.inviteEmail);
    expect(ownerInviteAudit(row, 'owner_invite.declined', null, null).actorType).toBe('SYSTEM');
  });
});
