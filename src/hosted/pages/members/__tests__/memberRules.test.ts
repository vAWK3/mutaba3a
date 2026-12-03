import { describe, expect, it } from 'vitest';
import { ApiError, type ProfileMember, type ProfileMembers } from '../../../api/client';
import { isLastOwner, memberFailure, pendingFor, seatsUsed, withRole, withoutMember } from '../memberRules';

const member = (over: Partial<ProfileMember>): ProfileMember => ({ name: 'Rana', role: 'OWNER', malafatRole: null, pending: false, you: false, kind: 'member', userId: 'u-1', invitationId: null, expiresAt: null, ...over });
const invite = (over: Partial<ProfileMember> = {}) => member({ name: 'sami@x.ps', role: 'SUBMITTER', pending: true, kind: 'invitation', userId: null, invitationId: 'i-1', expiresAt: '2026-12-10T10:00:00.000Z', ...over });

describe('seats (MUT-306: owners never count; pending invitations do)', () => {
  it('counts bookkeepers, submitters and pending invitations', () => {
    expect(seatsUsed([member({}), member({ userId: 'u-2', role: 'BOOKKEEPER' }), member({ userId: 'u-3', role: 'SUBMITTER' }), invite()])).toBe(3);
    expect(seatsUsed([member({})])).toBe(0);
    expect(seatsUsed([member({}), invite({ expired: true })])).toBe(0);
  });
});

describe('the last owner', () => {
  it('is the only owner member', () => {
    const owner = member({});
    expect(isLastOwner([owner, member({ userId: 'u-2', role: 'SUBMITTER' })], owner)).toBe(true);
    expect(isLastOwner([owner, member({ userId: 'u-2' })], owner)).toBe(false);
  });
  it('is never an invitation, and an invited owner does not count as a second owner', () => {
    const owner = member({});
    expect(isLastOwner([owner, invite({ role: 'OWNER' })], owner)).toBe(true);
    expect(isLastOwner([owner], invite({ role: 'OWNER' }))).toBe(false);
  });
});

describe('the list', () => {
  const list: ProfileMembers = { managedInMalafat: false, items: [member({}), invite()] };
  it('finds the pending invitation to an address, in any case', () => {
    expect(pendingFor(list.items, ' SAMI@x.ps ')?.invitationId).toBe('i-1');
    expect(pendingFor(list.items, 'other@x.ps')).toBeUndefined();
  });
  it('changes a role and removes a row', () => {
    expect(withRole(list, 'u-1', 'BOOKKEEPER').items[0].role).toBe('BOOKKEEPER');
    expect(withoutMember(list, { userId: null, invitationId: 'i-1' }).items).toHaveLength(1);
    expect(withoutMember(list, { userId: 'u-1', invitationId: null }).items).toHaveLength(1);
  });
});

describe('what a refusal means', () => {
  const api = (status: number, code: string, details: unknown = null) => new ApiError(status, code as never, code, details);
  it('maps the plan limit, the last owner and the rest', () => {
    expect(memberFailure(api(409, 'PLAN_LIMIT', { limit: 'members', used: 5, cap: 5 }))).toMatchObject({ kind: 'planLimit', limit: { limit: 'members', cap: 5 } });
    expect(memberFailure(api(409, 'CONFLICT', { reason: 'LAST_OWNER' }))).toEqual({ kind: 'lastOwner' });
    expect(memberFailure(api(409, 'CONFLICT', { reason: 'CREATOR' }))).toEqual({ kind: 'lastOwner' });
    expect(memberFailure(api(409, 'CONFLICT', { reason: 'MANAGED_IN_MALAFAT' }))).toEqual({ kind: 'stale' });
    expect(memberFailure(api(403, 'ROLE_NOT_PERMITTED'))).toEqual({ kind: 'stale' });
    expect(memberFailure(api(500, 'INTERNAL'))).toEqual({ kind: 'unreachable' });
    expect(memberFailure(new Error('x'))).toEqual({ kind: 'unreachable' });
  });
});
