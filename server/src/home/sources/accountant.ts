import type { HomeContext } from '../context.js';

export interface HomeAccountant {
  state: 'none' | 'connected';
  /** Accountant conversations with something unread. */
  unreadThreads: number;
  /** Document inquiries (MUT-1561) with something unread. */
  openInquiries: number;
  /** Requests from accountants to take the person on as a client, waiting for an answer (ADR-626). */
  pendingRequests: number;
  latest: { threadId: string; kind: 'message' | 'inquiry' | 'request'; fromName: string | null; at: string } | null;
}

/**
 * MUT-2043 (ADR-630): the Accountant section, owners and co-owners only (the route passes null for staff). Connected
 * while an accountant's grant is ACTIVE; the unread counts are this person's reads of the profile's accountant threads
 * and document inquiries; pending requests are the person's own (ACCOUNTANT_REQUESTS). `latest` is the newest unread
 * thread, else the newest pending request.
 */
export async function homeAccountant(ctx: HomeContext): Promise<HomeAccountant> {
  const { store, organization, userId } = ctx;
  const [grants, threads, requests] = await Promise.all([
    store.accountantGrants.listByOrganization(organization.id),
    store.support.unreadThreadsOf({ userId, organizationId: organization.id, kinds: ['accountant', 'document_inquiry'], authorKinds: ['accountant'] }),
    ctx.flags.accountantRequests ? store.accountantRequests.listPendingForTarget({ userId, email: ctx.userEmail, at: ctx.now }) : Promise.resolve([]),
  ]);
  const newest = threads[0];
  const request = requests[0];
  const requester = !newest && request ? await store.users.getById(request.accountantUserId) : null;
  return {
    state: grants.some((g) => g.status === 'ACTIVE') ? 'connected' : 'none',
    unreadThreads: threads.filter((t) => t.kind === 'accountant').length,
    openInquiries: threads.filter((t) => t.kind === 'document_inquiry').length,
    pendingRequests: requests.length,
    latest: newest
      ? { threadId: newest.threadId, kind: newest.kind === 'document_inquiry' ? 'inquiry' : 'message', fromName: newest.latestAuthorName, at: newest.latestAt.toISOString() }
      : request
        ? { threadId: request.id, kind: 'request', fromName: requester?.displayName ?? null, at: (request.resentAt ?? request.createdAt).toISOString() }
        : null,
  };
}
