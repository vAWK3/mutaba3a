import type { MemoryLedgerStore } from '../../repositories/memory.js';
import type { MembershipRole } from '../../repositories/ports.js';

/**
 * MUT-712: seat an existing member of an organization in another role (the memory store's members map, the way
 * routes-verdict.test.ts re-roles one), so a route test can act as a Bookkeeper or a Submitter on a Malafat firm.
 */
export async function reroleMember(store: MemoryLedgerStore, userId: string, organizationId: string, role: MembershipRole): Promise<void> {
  const member = await store.memberships.find(userId, organizationId);
  if (!member) throw new Error(`No membership for ${userId} on ${organizationId}`);
  (store as unknown as { members: Map<string, unknown> }).members.set(`${userId}:${organizationId}`, { ...member, role });
}
