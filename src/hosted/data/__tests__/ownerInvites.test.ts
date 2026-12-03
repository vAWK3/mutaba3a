import { describe, expect, it } from 'vitest';
import { ApiError, type HostedProfile, type OwnerInvite } from '../../api/client';
import { handoverOfferFor, inviteDay, inviteRefusal, ownersView, takeOverRefusal } from '../ownerInvites';

/** MUT-1099: what the Owners section shows about invitations and the handover, by role and state. */
const ME = 'me';
const owner = (userId: string, creator: boolean) => ({ userId, name: userId, email: `${userId}@studio.ps`, creator });
const invite = (over: Partial<OwnerInvite> = {}): OwnerInvite => ({ id: 'i1', email: 'reem@studio.ps', kind: 'CO_OWNER', state: 'pending', invitedAt: '2026-12-03T09:00:00.000Z', expiresAt: '2026-12-17T09:00:00.000Z', targetUserId: null, ...over });
const profile = (owners: ReturnType<typeof owner>[], ownerInvites: OwnerInvite[] | null, ownerLimit = 3) =>
  ({ id: 'p', name: 'S&H', owned: true, type: 'BUSINESS', writerOfRecord: null, owners, ownerInvites, ownerLimit }) as unknown as HostedProfile;
const apiError = (status: number, code: string, details: unknown) => new ApiError(status, code as never, code, details as never, 'req');

describe('ownersView', () => {
  it('main owner, invites on, a seat free: Invite, and Hand over with a co-owner', () => {
    const view = ownersView(profile([owner(ME, true), owner('lina', false)], []), ME);
    expect(view).toMatchObject({ invitesOn: true, mainOwner: true, canInvite: true, canHandOver: true, seats: { used: 2, limit: 3 } });
    expect(view.coOwners.map((o) => o.userId)).toEqual(['lina']);
  });

  it('pending invitations hold seats: full at the limit', () => {
    const view = ownersView(profile([owner(ME, true), owner('lina', false)], [invite()]), ME);
    expect(view).toMatchObject({ canInvite: false, seats: { used: 3, limit: 3 } });
  });

  it('declined and ended rows hold no seat and are the main owner’s only', () => {
    const rows = [invite({ state: 'declined' }), invite({ id: 'i2', state: 'ended' })];
    expect(ownersView(profile([owner(ME, true)], rows), ME)).toMatchObject({ canInvite: true, closed: rows, seats: { used: 1 } });
    expect(ownersView(profile([owner('basel', true), owner(ME, false)], rows), ME).closed).toEqual([]);
  });

  it('a co-owner sees pending rows but never acts', () => {
    const view = ownersView(profile([owner('basel', true), owner(ME, false)], [invite()]), ME);
    expect(view).toMatchObject({ mainOwner: false, canInvite: false, canHandOver: false });
    expect(view.pending).toHaveLength(1);
  });

  it('a pending handover names its receiver and hides Hand over; a declined one is for dismissing', () => {
    const waiting = invite({ id: 'h', kind: 'HANDOVER', targetUserId: 'lina' });
    const view = ownersView(profile([owner(ME, true), owner('lina', false)], [waiting]), ME);
    expect(view.handover).toMatchObject({ invite: { id: 'h' }, receiver: { userId: 'lina' } });
    expect(view.canHandOver).toBe(false);
    expect(view.pending).toEqual([]);
    const declined = ownersView(profile([owner(ME, true), owner('lina', false)], [invite({ id: 'h', kind: 'HANDOVER', targetUserId: 'lina', state: 'declined' })]), ME);
    expect(declined.closedHandover).toMatchObject({ invite: { state: 'declined' } });
    expect(declined.canHandOver).toBe(true);
  });

  it('nothing while the server has invitations off (AC10)', () => {
    expect(ownersView(profile([owner(ME, true), owner('lina', false)], null), ME)).toMatchObject({ invitesOn: false, canInvite: false, canHandOver: false });
  });

  it('no Hand over without a co-owner', () => {
    expect(ownersView(profile([owner(ME, true)], []), ME).canHandOver).toBe(false);
  });
});

describe('handoverOfferFor', () => {
  it('finds the offer for this profile', () => {
    const offer = { inviteId: 'h', profileId: 'p', profileName: 'S&H', fromName: 'Basel', fromEmail: 'b@s.ps', expiresAt: '2026-12-17T09:00:00.000Z' };
    expect(handoverOfferFor({ handoverOffers: [offer] }, 'p')).toBe(offer);
    expect(handoverOfferFor({}, 'p')).toBeNull();
  });
});

describe('inviteDay', () => {
  it('names the month the Levantine way in Arabic', () => {
    expect(inviteDay('2026-12-17T09:00:00.000Z', 'ar')).toContain('كانون الأول');
    expect(inviteDay('2026-12-17T09:00:00.000Z', 'en')).toBe('December 17');
  });
});

describe('inviteRefusal (ux F-1)', () => {
  it.each([
    [apiError(422, 'VALIDATION_FAILED', { reason: 'SELF_INVITE' }), 'hosted.profiles.owners.errors.self'],
    [apiError(409, 'CONFLICT', { reason: 'ALREADY_OWNER' }), 'hosted.profiles.owners.errors.alreadyOwner'],
    [apiError(409, 'CONFLICT', { reason: 'ALREADY_INVITED' }), 'hosted.profiles.owners.errors.alreadyInvited'],
    [apiError(429, 'RATE_LIMITED', {}), 'hosted.profiles.owners.errors.rateLimited'],
    [apiError(422, 'VALIDATION_FAILED', { field: 'email' }), 'hosted.profiles.owners.errors.email'],
    [new TypeError('offline'), 'hosted.profiles.owners.errors.generic'],
  ])('%s → %s', (error, key) => {
    expect(inviteRefusal(error).key).toBe(key);
  });

  it('a seat taken meanwhile closes the field and re-reads', () => {
    expect(inviteRefusal(apiError(409, 'CONFLICT', { reason: 'OWNER_LIMIT', limit: 3 }))).toMatchObject({ seatsFull: true, refetchMe: true });
  });
});

describe('takeOverRefusal (Q2 = B)', () => {
  it('maps the receiver’s caps', () => {
    expect(takeOverRefusal(apiError(409, 'PLAN_LIMIT', { limit: 'businesses', cap: 1 }))).toEqual({ kind: 'planLimit', cap: 1 });
    expect(takeOverRefusal(apiError(409, 'CONFLICT', { reason: 'PROFILE_LIMIT', limit: 6 }))).toEqual({ kind: 'profileLimit', limit: 6 });
    expect(takeOverRefusal(apiError(404, 'NOT_FOUND', { reason: 'INVITE_CANCELLED' }))).toEqual({ kind: 'gone' });
  });
});
