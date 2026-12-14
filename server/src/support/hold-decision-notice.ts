import type { UserLocale } from '../repositories/ports.js';
import { clientSideOf } from './kinds/accountant.js';
import { conversationAccess, openPairThread, writeInThread, type ThreadDeps } from './threads.js';

/**
 * MUT-1952 (ADR-560 follow-up): when the accountant decides on a held allocation number, the owner is told in the
 * accountant's conversation with the profile: a thread message, whose push and mail the thread service plans as for any
 * accountant message (quiet hours and mutes included). Nothing new is a channel. Best effort: the caller keeps the
 * decision whatever happens here.
 */
export type HoldChoice = 'CONTINUE' | 'CANCEL' | 'FURTHER_OBJECTION';

/** The line the owner reads, in the owner's language. No names, amounts or numbers. */
export const HOLD_DECISION_TEXT: Readonly<Record<HoldChoice, Readonly<Record<UserLocale, string>>>> = {
  CONTINUE: {
    ar: 'وافق المحاسب على إصدار الفاتورة المعلّقة بلا رقم. أصدِرها من جديد.',
    en: 'Your accountant approved issuing the held invoice without a number. Issue it again.',
    he: 'רואה החשבון אישר להפיק את החשבונית העצורה ללא מספר. הפיקו אותה שוב.',
  },
  CANCEL: {
    ar: 'ألغى المحاسب الفاتورة المعلّقة.',
    en: 'Your accountant cancelled the held invoice.',
    he: 'רואה החשבון ביטל את החשבונית העצורה.',
  },
  FURTHER_OBJECTION: {
    ar: 'طلب المحاسب من سلطة الضرائب مراجعة الفاتورة المعلّقة.',
    en: 'Your accountant asked the Tax Authority to review the held invoice.',
    he: 'רואה החשבון ביקש מרשות המסים לבחון מחדש את החשבונית העצורה.',
  },
};

export async function notifyOwnerOfHoldDecision(
  deps: ThreadDeps,
  input: { accountantUserId: string; organizationId: string; choice: HoldChoice; now: Date; requestId: string | null; dispatchSoon: (now: Date) => void },
): Promise<void> {
  const [ownerId] = await clientSideOf(deps.resolver, input.organizationId);
  const owner = ownerId ? await deps.resolver.store.users.getById(ownerId) : null;
  const locale = (owner?.locale ?? 'ar') as UserLocale;
  const { thread } = await openPairThread(deps, { accountantUserId: input.accountantUserId, organizationId: input.organizationId, locale, channel: 'web', now: input.now, requestId: input.requestId });
  const { access } = await conversationAccess(deps, thread.id, input.accountantUserId, input.now);
  await writeInThread(deps, thread, access, { userId: input.accountantUserId, body: HOLD_DECISION_TEXT[input.choice][locale], now: input.now, requestId: input.requestId, retryAfter: () => undefined });
  input.dispatchSoon(input.now);
}
