import { readableBooksOf, type ResolverDeps } from '../../accountant-messages/recipients.js';

/**
 * MUT-1711 (ADR-508 §6-§7, MUT-1550's seam): the one function that names a profile's accountant side: who reads and writes
 * its `accountant` threads, and who a client's reply reaches. Today: every accountant with an ACTIVE grant on the
 * profile whose book is readable for them (the same gate as GET /v1/clients and the broadcast's Who step:
 * `readableBooksOf`, so a lapsed Accountant plan past its free books hides the thread until the book is readable again).
 * MUT-1550 replaces the body with "the account manager, else the office owner" without touching threads.
 */
export async function accountantSideOf(deps: ResolverDeps, organizationId: string, now: Date): Promise<string[]> {
  const grants = await deps.store.accountantGrants.listByOrganization(organizationId);
  const holders = [...new Set(grants.filter((g) => g.status === 'ACTIVE' && g.accountantUserId !== null).map((g) => g.accountantUserId!))];
  const readable = await Promise.all(holders.map(async (id) => ((await readableBooksOf(deps, id, now)).includes(organizationId) ? id : null)));
  return readable.filter((id): id is string => id !== null);
}
