/**
 * MUT-1711 (ADR-508 §4): one policy per thread kind. The thread services ask the policy who may read and write a thread,
 * never the kind directly. Another person's thread is 404, never 403 (ADR-470 d2): a policy answers `null` for anyone
 * who is not a participant, and the route turns that into the same 404 a missing thread gets.
 *
 *   support     the requester (person-scoped), as the desk has always done (kinds/support.ts)
 *   accountant  every owner of the profile, and the accountant while their grant is ACTIVE and the book readable
 *               (kinds/accountant.ts)
 *   document_inquiry  a question about one record: every owner, and whoever is on the accountant side (kinds/document-inquiry.ts)
 *   review      the assigned reviewer while their reviewer role is set (kinds/review.ts, MUT-2257)
 * access_request gets its policy with MUT-1426.
 */

/** Which side of a conversation a participant is on. */
export type ThreadSide = 'client' | 'accountant';

/**
 * What a participant may do. `ended`: they read it but may not write (the accountant's grant ended, or the accountant's
 * account is gone): a write answers 409 THREAD_ENDED.
 */
export interface ThreadAccess {
  side: ThreadSide;
  write: 'open' | 'ended';
}

export interface ThreadKindPolicy<Thread, Deps> {
  readonly kind: string;
  /** The caller's access, or null (not a participant: 404). */
  access(deps: Deps, thread: Thread, userId: string, now: Date): Promise<ThreadAccess | null>;
}
