import { readableBooksOf, type ResolverDeps } from '../../accountant-messages/recipients.js';
import { routedAccountantsOf, type RoutedRecipient } from '../../accountants/alert-routing.js';
import type { ConversationThreadRecord } from '../records.js';

/**
 * MUT-1711 (ADR-508 §6-§7, MUT-1550's seam): the one function that names a profile's accountant side: who reads and writes
 * its `accountant` threads, and who a client's reply reaches. Today: every accountant with an ACTIVE grant on the
 * profile whose book is readable for them (the same gate as GET /v1/clients and the broadcast's Who step:
 * `readableBooksOf`, so a lapsed Accountant plan past its free books hides the thread until the book is readable again).
 * MUT-1550 leaves this as it is (who may read the thread); who an alert reaches is `routedSideOf` below.
 */
export async function accountantSideOf(deps: ResolverDeps, organizationId: string, now: Date): Promise<string[]> {
  const grants = await deps.store.accountantGrants.listByOrganization(organizationId);
  const holders = [...new Set(grants.filter((g) => g.status === 'ACTIVE' && g.accountantUserId !== null).map((g) => g.accountantUserId!))];
  const readable = await Promise.all(holders.map(async (id) => ((await readableBooksOf(deps, id, now)).includes(organizationId) ? id : null)));
  return readable.filter((id): id is string => id !== null);
}

/**
 * MUT-1550: who a client's alert reaches now, and why: an office's client reaches its account manager, else the office
 * owners; a grant with no office reaches its holder (readable book). Read at send time, so reassigning moves new alerts
 * only. An office's people are not held to a plan's free books here: the office's plan is MUT-1724's.
 */
export async function routedSideOf(deps: ResolverDeps, organizationId: string, now: Date, holderId?: string): Promise<RoutedRecipient[]> {
  const routed = await routedAccountantsOf(deps.store, organizationId, holderId);
  const kept = await Promise.all(routed.map(async (r) => (r.to !== 'holder' || (await readableBooksOf(deps, r.userId, now)).includes(organizationId) ? r : null)));
  return kept.filter((r): r is RoutedRecipient => r !== null);
}

/**
 * MUT-2894: who a client's message in this thread reaches. A conversation is the client's with one accountant: only the
 * people their access routes to, never another office's. A question about a record is every accountant's (ADR-747).
 */
export async function routedInThread(deps: ResolverDeps, thread: Pick<ConversationThreadRecord, 'kind' | 'organizationId' | 'counterpartyUserId'>, now: Date): Promise<RoutedRecipient[]> {
  if (thread.kind === 'document_inquiry') return routedSideOf(deps, thread.organizationId, now);
  return thread.counterpartyUserId === null ? [] : routedSideOf(deps, thread.organizationId, now, thread.counterpartyUserId);
}

/**
 * MUT-1814: everyone on a profile's accountant side by role, whether or not they also own the book: every ACTIVE grant
 * holder, plus whoever its alerts are routed to (an account manager, an office owner). An accountant's message is
 * «from your accountant» only to a client: these people get it in the app, never as a push or a mail.
 */
export async function accountantStaffOf(deps: Pick<ResolverDeps, 'store'>, organizationId: string): Promise<Set<string>> {
  const [grants, routed] = await Promise.all([deps.store.accountantGrants.listByOrganization(organizationId), routedAccountantsOf(deps.store, organizationId)]);
  const holders = grants.filter((g) => g.status === 'ACTIVE' && g.accountantUserId !== null).map((g) => g.accountantUserId!);
  return new Set([...holders, ...routed.map((r) => r.userId)]);
}

/** MUT-1814: the channels an owner gets for an accountant's message: the app row always; push and mail only for a client. */
export function clientChannelsOnly<T extends { channel: string }>(channels: readonly T[], isStaff: boolean): T[] {
  return channels.filter((c) => !isStaff || c.channel === 'APP');
}
