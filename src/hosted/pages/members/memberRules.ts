import { ApiError, apiErrorReason, retryMinutes, type FirmRole, type ProfileMember, type ProfileMembers } from '../../api/client';
import { planLimitOf, type PlanLimit } from '../../data/planUsage';

/**
 * MUT-1130 (MUT-306's contract, MUT-298 ux §3.1): the Members page's pure rules. Who is the last
 * owner, and what each refusal means. The server decides every one of them; this only names what the page shows.
 */

export const FIRM_ROLES: readonly FirmRole[] = ['SUBMITTER', 'BOOKKEEPER', 'OWNER'];

/** A person on the firm, or an owner's pending invitation. */
export const isInvitation = (member: ProfileMember): boolean => member.kind === 'invitation';

/** One owner left: their role and Remove are off (the server answers 409 LAST_OWNER). */
export function isLastOwner(items: readonly ProfileMember[], member: ProfileMember): boolean {
  if (isInvitation(member) || member.role !== 'OWNER') return false;
  return items.filter((item) => !isInvitation(item) && item.role === 'OWNER').length <= 1;
}

/** The pending invitation to this address, if any (the drawer turns Send into Resend). */
export function pendingFor(items: readonly ProfileMember[], email: string): ProfileMember | undefined {
  const wanted = email.trim().toLowerCase();
  return items.find((item) => isInvitation(item) && item.name.toLowerCase() === wanted);
}

/** The list with one member's role changed (the optimistic write, and its undo). MUT-2574: a new role starts without clients' payroll. */
export function withRole(list: ProfileMembers, userId: string, role: FirmRole): ProfileMembers {
  return { ...list, items: list.items.map((item) => (item.userId === userId ? { ...item, role, clientPayroll: undefined } : item)) };
}

/** MUT-1893: on the business's Barmajiyat team, with no role in MTB3A. */
export const isWithoutAccess = (member: ProfileMember): boolean => member.onTeam === true;

/** MUT-1893: the list with somebody on the team given their first role, or (null) back without one. */
export function withTeamRole(list: ProfileMembers, userId: string, role: FirmRole | null): ProfileMembers {
  return { ...list, items: list.items.map((item) => (item.userId === userId ? { ...item, role, onTeam: role ? undefined : (true as const) } : item)) };
}

/** MUT-2574: the list with one staff member's payroll switch changed. */
export function withPayroll(list: ProfileMembers, userId: string, clientPayroll: boolean): ProfileMembers {
  return { ...list, items: list.items.map((item) => (item.userId === userId ? { ...item, clientPayroll } : item)) };
}

export function withoutMember(list: ProfileMembers, member: Pick<ProfileMember, 'userId' | 'invitationId'>): ProfileMembers {
  return { ...list, items: list.items.filter((item) => (member.userId ? item.userId !== member.userId : item.invitationId !== member.invitationId)) };
}

export type MemberFailure =
  | { kind: 'planLimit'; limit: PlanLimit }
  | { kind: 'rateLimited'; minutes: number }
  /** LAST_OWNER and CREATOR: the same line, "Last owner". */
  | { kind: 'lastOwner' }
  /** The page was stale (not an owner any more, Malafat manages it now, the invitation is gone): read it again. */
  | { kind: 'stale' }
  | { kind: 'unreachable' };

export function memberFailure(error: unknown): MemberFailure {
  if (!(error instanceof ApiError)) return { kind: 'unreachable' };
  const limit = planLimitOf(error);
  if (limit?.limit === 'members') return { kind: 'planLimit', limit };
  if (error.status === 429) return { kind: 'rateLimited', minutes: retryMinutes(error) };
  if (error.status === 409) {
    const reason = apiErrorReason(error);
    return reason === 'LAST_OWNER' || reason === 'CREATOR' ? { kind: 'lastOwner' } : { kind: 'stale' };
  }
  if (error.status === 403 || error.status === 404) return { kind: 'stale' };
  return { kind: 'unreachable' };
}

/** An invitation past its 7 days: Resend, or Revoke to free its seat. */
export function isExpired(member: Pick<ProfileMember, 'expired'>): boolean {
  return member.expired === true;
}
