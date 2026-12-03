/**
 * MUT-1102 (epic MUT-1101, ADR-381, plan T6): who hears about a creator's pilot ending. The creator, and every OWNER
 * member of the creator's co-ownable business profiles (ADR-163 `canCoOwn`), ACTIVE and not closing their account,
 * each once. Co-owned profiles follow the creator's entitlement (resolveEntitlement reads `ownerUserId`), so they follow
 * the creator's stage too. Read by the pilot-end jobs (MUT-1104 mail, MUT-1107 push) and the operator list (MUT-1108).
 */
import { canCoOwn, ownedProfilesOf } from '../personal-profile.js';
import type { LedgerStore, UserRecord } from '../repositories/ports.js';

export interface PilotRecipient {
  userId: string;
  /** `creator`: the pilot is theirs. `co-owner`: an OWNER of one of the creator's businesses (the "Managed by" mails). */
  role: 'creator' | 'co-owner';
  /** The creator's businesses this co-owner owns with them (empty for the creator). */
  organizationIds: string[];
}

type RecipientStore = Pick<LedgerStore, 'memberships' | 'organizations' | 'users'>;

/** The creator first, then co-owners in the order they joined; nobody twice; only people who can be told. */
export async function pilotRecipientsOf(store: RecipientStore, creatorUserId: string): Promise<PilotRecipient[]> {
  const creator = await store.users.getById(creatorUserId);
  const recipients: PilotRecipient[] = reachable(creator) ? [{ userId: creatorUserId, role: 'creator', organizationIds: [] }] : [];
  const businesses = (await ownedProfilesOf(store, creatorUserId)).filter((o) => canCoOwn(o));
  if (businesses.length === 0) return recipients;
  const coOwners = new Map<string, string[]>();
  for (const owner of await store.memberships.listOwnersOf(businesses.map((o) => o.id))) {
    if (owner.userId === creatorUserId) continue;
    coOwners.set(owner.userId, [...(coOwners.get(owner.userId) ?? []), owner.organizationId]);
  }
  for (const [userId, organizationIds] of coOwners) {
    if (reachable(await store.users.getById(userId))) recipients.push({ userId, role: 'co-owner', organizationIds });
  }
  return recipients;
}

/** ACTIVE (not disabled, not waiting for review) and not closing their account. */
function reachable(user: UserRecord | null): user is UserRecord {
  return user !== null && user.status === 'ACTIVE' && user.closure === null;
}
