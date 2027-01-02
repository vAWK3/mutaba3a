import type { AccountantGrantRecord } from '../repositories/ports.js';
import { ACCOUNTANT_INVITE_TTL_MS, isLiveGrant } from './grants.js';

/**
 * MUT-2892: what opening a Barmajiyat Team accountant invitation does to a profile's grants; both stores ask here, under
 * the profile's lock. Kept free of Node-only imports, like grants.ts (the memory store runs in the browser).
 *
 * The Team keeps its invitation PENDING for its 14 days whatever happens here, so each grant made from one remembers
 * which (its id, and its expiry: sending it again keeps the id and moves the expiry). One that was accepted, declined or
 * removed here is over, and so is one sent before the person's access ended: only inviting again opens the door again.
 */
export interface TeamInviteRef {
  id: string;
  expiresAt: Date;
  /** The Barmajiyat account whose verified address the Team matched: the only one that may accept. */
  uid: string;
}

export type TeamOfferDecision = { kind: 'refuse' } | { kind: 'renew'; grantId: string } | { kind: 'create'; expired: string[] };

/** `grants`: every grant of the profile to this address or this person, ended ones too. `live`: the profile's live ones, all of them. */
export function decideTeamOffer(grants: readonly AccountantGrantRecord[], live: number, input: { invite: TeamInviteRef; at: Date; max: number }): TeamOfferDecision {
  const { invite, at, max } = input;
  const sentAt = invite.expiresAt.getTime() - ACCOUNTANT_INVITE_TTL_MS;
  let open: AccountantGrantRecord | null = null;
  const expired: string[] = [];
  for (const g of grants) {
    if (g.status === 'ACTIVE') return { kind: 'refuse' };
    if (g.status === 'PENDING') {
      if (g.teamInviteId !== null) open = g;
      // MTB3A's own invitation has its own link, which a second token would break.
      else if (isLiveGrant(g, at)) return { kind: 'refuse' };
      else expired.push(g.id);
      continue;
    }
    if (g.teamInviteId === invite.id && g.teamInviteExpiresAt?.getTime() === invite.expiresAt.getTime()) return { kind: 'refuse' };
    // Closed because its time ran out isn't a decision about the person; anything else is.
    const ranOut = g.acceptedAt === null && g.revokedAt !== null && g.revokedAt >= g.inviteExpiresAt;
    if (!ranOut && (g.revokedAt?.getTime() ?? 0) >= sentAt) return { kind: 'refuse' };
  }
  if (live - (open && isLiveGrant(open, at) ? 1 : 0) >= max) return { kind: 'refuse' };
  return open ? { kind: 'renew', grantId: open.id } : { kind: 'create', expired };
}
