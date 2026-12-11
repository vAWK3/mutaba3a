import { ownsProfile, profileOwnerOf } from '../personal-profile.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';

/**
 * MUT-1363 (epic MUT-1362, ADR-502 draft): the other profiles of the same person. The one place that decides who a
 * profile's siblings are, read by To review's "Also in" chip and, with MUT-1364, by the Books check's R8.
 *
 * A sibling is a live profile with the same creator (`profileOwnerOf`), never the profile itself and never a Malafat firm.
 * A client's books reached through an accountant grant, and a profile shared with the person, have another creator, so
 * they are never siblings. It is decided from the profile, not the caller, so a batch or month-close run (no user)
 * agrees with a request.
 */
export async function siblingProfiles(store: { organizations: Pick<LedgerStore['organizations'], 'listOwnedBy'> }, organization: Pick<Organization, 'id' | 'ownerUserId' | 'personalOwnerUserId'>): Promise<Organization[]> {
  const creator = profileOwnerOf(organization);
  if (creator === null) return [];
  const owned = await store.organizations.listOwnedBy(creator);
  return owned.filter((o) => o.id !== organization.id && o.memberSyncAt === null);
}

/**
 * The siblings `userId` also owns (`ownsProfile`: the creator, or an OWNER of a co-ownable profile). A profile's name is
 * shown only to someone who owns it, so a co-owner of one profile never learns the names of the creator's others.
 */
export async function ownedSiblings(store: { organizations: Pick<LedgerStore['organizations'], 'listOwnedBy'>; memberships: Pick<LedgerStore['memberships'], 'find'> }, organization: Pick<Organization, 'id' | 'ownerUserId' | 'personalOwnerUserId'>, userId: string): Promise<Organization[]> {
  const siblings = await siblingProfiles(store, organization);
  // The creator needs no membership lookup; only a profile someone else created (a co-owned one) is asked.
  const owned = await Promise.all(siblings.map(async (s) => profileOwnerOf(s) === userId || ownsProfile(s, userId, (await store.memberships.find(userId, s.id))?.role ?? null)));
  return siblings.filter((_, i) => owned[i]);
}
