import type { UserLocale } from '../repositories/ports.js';
import { clientSideOf } from './kinds/accountant.js';
import { conversationAccess, openPairThread, writeInThread, type ThreadDeps } from './threads.js';

/**
 * MUT-2001 (ADR-567): the note on an accepted accountant request becomes the first message of the accountant's
 * conversation with that profile, written as the accountant's message (the thread service plans its push and mail as
 * for any accountant message: quiet hours, mutes and blocks included). Runs on the store beneath the guard: the client
 * accepts, the accountant is the author. Best effort: the caller keeps the accept whatever happens here.
 */
export async function writeRequestNote(
  deps: ThreadDeps,
  input: { accountantUserId: string; organizationId: string; body: string; now: Date; requestId: string | null; dispatchSoon: (now: Date) => void },
): Promise<void> {
  const [ownerId] = await clientSideOf(deps.resolver, input.organizationId);
  const owner = ownerId ? await deps.resolver.store.users.getById(ownerId) : null;
  const locale = (owner?.locale ?? 'ar') as UserLocale;
  const { thread } = await openPairThread(deps, { accountantUserId: input.accountantUserId, organizationId: input.organizationId, locale, channel: 'web', now: input.now, requestId: input.requestId });
  const { access } = await conversationAccess(deps, thread.id, input.accountantUserId, input.now);
  await writeInThread(deps, thread, access, { userId: input.accountantUserId, body: input.body, now: input.now, requestId: input.requestId, retryAfter: () => undefined });
  input.dispatchSoon(input.now);
}
