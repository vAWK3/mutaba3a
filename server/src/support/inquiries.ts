import { monthWindow } from '../accountant-messages/rules.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import { nextPlanFor, planLimitError } from '../billing/plan-limit.js';
import { ApiError } from '../errors.js';
import type { RateLimiter } from '../rate-limit.js';
import type { UserLocale } from '../repositories/ports.js';
import { hardCapOf } from '../usage/caps.js';
import { resetsOn } from '../usage/month.js';
import { personPlanOf } from '../usage/plan-of.js';
import { userSubjectKey } from '../usage/subject.js';
import { accountantSubject, type InquirySubjectDeps } from './inquiry-subjects.js';
import { clientSideOf } from './kinds/accountant.js';
import { checkNotBlocked } from './kinds/accountant-rules.js';
import { inquirySideOf } from './kinds/document-inquiry.js';
import { inquiryClosed, noticeOwners, recordThreadAudit, writeInThread, type ThreadDeps, type WriteResult } from './threads.js';
import type { ConversationThreadRecord, InquiryReason, InquirySubject, SupportChannel } from './records.js';

/**
 * MUT-1563 (epic MUT-1561, ADR-747): the accountant asks the client about one record, on the thread model.
 *
 *   ask     404 for a record they cannot read (inquiry-subjects.ts). One open question per record: asking again adds a
 *           message and its reasons to the open one, counts nothing and pushes nothing within 15 minutes of the last.
 *           A new one takes 1 of the month's ACCT_MESSAGES with the sends (409 PLAN_LIMIT past it), 60 an hour, and is
 *           exempt from the starter cadence.
 *   close   the accountant side only; a write afterwards is 409 INQUIRY_CLOSED and the next ask opens a new thread.
 */
export const NEW_INQUIRIES_PER_HOUR = 60;

export interface InquiryDeps extends ThreadDeps {
  subjects: InquirySubjectDeps;
  /** 60 new questions an hour per accountant. */
  inquiryLimiter: RateLimiter;
}

export interface AskInput {
  accountantUserId: string;
  organizationId: string;
  subject: InquirySubject;
  reasons: readonly InquiryReason[];
  text: string;
  locale: UserLocale;
  channel: SupportChannel;
  now: Date;
  requestId: string | null;
  canUpgrade: boolean;
  retryAfter: (seconds: number) => void;
}

const notFound = () => new ApiError('NOT_FOUND', 'Not found');

export async function askAboutRecord(deps: InquiryDeps, input: AskInput): Promise<WriteResult & { created: boolean }> {
  const { store } = deps.resolver;
  const organization = await store.organizations.getById(input.organizationId);
  if (!organization || !(await inquirySideOf(deps.resolver, input.organizationId, input.now)).has(input.accountantUserId)) throw notFound();
  const label = await accountantSubject(deps.subjects, organization, input.accountantUserId, input.subject);
  if (!label) throw notFound();
  if (input.subject.type !== 'expense' && input.reasons.includes('wrong_category')) throw new ApiError('VALIDATION_FAILED', 'Only an expense has a category', { field: 'reasons', reason: 'REASON_NOT_OFFERED' });
  await checkNotBlocked(store, input.accountantUserId, await clientSideOf(deps.resolver, input.organizationId));

  const open = (await deps.store.support.inquiriesOf(input.organizationId, input.subject)).find((t) => t.closedAt === null);
  if (open) return { ...(await askAgain(deps, open, input)), created: false };

  const decision = await deps.inquiryLimiter.check(`inquiry:${input.accountantUserId}`, input.now);
  if (!decision.allowed) {
    input.retryAfter(decision.retryAfterSeconds);
    throw new ApiError('RATE_LIMITED', 'Too many questions; try again later', { reason: 'INQUIRY_RATE', retryAfterSeconds: decision.retryAfterSeconds });
  }
  const [person, plan, limits] = await Promise.all([store.users.getById(input.accountantUserId), personPlanOf(store, input.accountantUserId, input.now), limitsOf(store, input.now)]);
  const month = monthWindow(input.now);
  const result = await deps.store.support.openInquiry({
    organizationId: input.organizationId,
    accountantUserId: input.accountantUserId,
    accountantName: (person?.displayName ?? '').slice(0, 120),
    subject: input.subject,
    label,
    reasons: [...new Set(input.reasons)],
    body: input.text,
    locale: input.locale,
    channel: input.channel,
    usage: { stamp: { subjectKey: userSubjectKey(input.accountantUserId), plan, door: input.channel === 'web' ? 'PORTAL' : 'PHONE', actorUserId: input.accountantUserId, limits }, cap: hardCapOf(plan, 'ACCT_MESSAGES', null, limits), monthFrom: month.from, monthTo: month.to },
    at: input.now,
  });
  if (result.kind === 'over_cap') {
    deps.events.inquiryCapped?.();
    throw planLimitError({ limit: 'accountantMessages', plan, nextPlan: nextPlanFor(plan), canUpgrade: input.canUpgrade, used: result.used, cap: result.cap, resetsOn: resetsOn(month.month) });
  }
  if (result.kind === 'exists') return { ...(await askAgain(deps, result.thread, input)), created: false };
  const { thread, message } = result;
  const deferredUntil = await noticeOwners(deps, thread, message.id, input.accountantUserId, input.now);
  await recordThreadAudit(deps, thread, { action: 'thread.created', actorId: input.accountantUserId, requestId: input.requestId, metadata: { kind: 'document_inquiry', subjectType: input.subject.type, subjectId: input.subject.id, reasons: thread.reasons.join(',') } });
  deps.events.inquiryCreated?.({ reasons: thread.reasons, subject_type: input.subject.type });
  return { thread, message, deferredUntil, created: true };
}

/** Another reason (or line) on the open question: the same thread, back to Open, nothing counted. */
async function askAgain(deps: InquiryDeps, thread: ConversationThreadRecord, input: AskInput): Promise<WriteResult> {
  const written = await writeInThread(deps, thread, { side: 'accountant', write: 'open' }, { userId: input.accountantUserId, body: input.text, reasons: [...new Set(input.reasons)], now: input.now, requestId: input.requestId, retryAfter: input.retryAfter });
  await deps.store.support.addInquiryReasons(thread.id, input.reasons);
  return { ...written, thread: { ...written.thread, reasons: [...new Set([...thread.reasons, ...input.reasons])] } };
}

export async function closeInquiry(deps: ThreadDeps, thread: ConversationThreadRecord, input: { userId: string; now: Date; requestId: string | null }): Promise<ConversationThreadRecord> {
  const closed = await deps.store.support.closeInquiry({ threadId: thread.id, userId: input.userId, at: input.now });
  if (!closed) throw inquiryClosed();
  await recordThreadAudit(deps, closed, { action: 'thread.closed', actorId: input.userId, requestId: input.requestId, metadata: { kind: 'document_inquiry' } });
  return closed;
}
