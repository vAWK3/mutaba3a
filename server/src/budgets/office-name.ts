import type { LedgerStore } from '../repositories/ports.js';

type NameStore = Pick<LedgerStore, 'accountantGrants' | 'organizations' | 'users'>;

/**
 * MUT-1515: who an accountant's budget work is shown as: the office that holds the grant, never which of its people
 * (ADR-512 B12); an accountant with no office yet is shown by their own name, as the owner invited them. Null when the
 * access is gone, or when several offices hold one and nothing says which: the client then says just "the accountant".
 */
export async function officeNameFor(store: NameStore, organizationId: string, userId: string): Promise<string | null> {
  const active = (await store.accountantGrants.listByOrganization(organizationId)).filter((g) => g.status === 'ACTIVE');
  const grant = active.find((g) => g.accountantUserId === userId) ?? (active.length === 1 ? active[0]! : null);
  if (!grant) return null;
  if (grant.officeOrganizationId) return (await store.organizations.getById(grant.officeOrganizationId))?.name ?? null;
  return grant.accountantUserId ? ((await store.users.getById(grant.accountantUserId))?.displayName ?? null) : null;
}
