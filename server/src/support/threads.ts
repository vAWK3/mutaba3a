import { resolveBooks, type ResolverDeps } from '../accountant-messages/recipients.js';
import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, NewThreadDelivery, UserLocale } from '../repositories/ports.js';
import { ACCOUNTANT_POLICY, clientSideOf } from './kinds/accountant.js';
import { accountantStaffOf, clientChannelsOnly } from './kinds/accountant-side.js';
import { accountantSideOf, routedSideOf } from './kinds/accountant-side.js';
import { nextSendableAt } from '../accountant-messages/rules.js';
import { mailWanted } from '../email/unsubscribe.js';
import { CLIENT_NOTICE_WINDOW_MS, clientNoticePlan, type NoticePlan } from './kinds/accountant-notices.js';
import { checkNotBlocked, checkRate, checkStarterCadence, startsConversation, type ThreadLimiters } from './kinds/accountant-rules.js';
import type { ThreadEvents } from './kinds/events.js';
import type { ThreadAccess, ThreadSide } from './kinds/policy.js';
import { DOCUMENT_INQUIRY_POLICY } from './kinds/document-inquiry.js';
import type { ThreadKindPolicy } from './kinds/policy.js';
import { InquiryClosed, ThreadFileUnavailable, type ConversationKind, type InquiryAnswer, type InquiryReason, type ConversationThreadRecord, type SupportChannel, type SupportMessageRecord } from './records.js';

/**
 * MUT-1711 (MUT-1427 S1, ADR-508): the conversation service, the generalised open / write / read of the support thread
 * model for the `accountant` kind. Routes call it after the flag; it asks the kind's policy who may read and write.
 *
 *   - Opening: only the accountant side opens a pair's thread (one per profile and accountant, `pairThread`).
 *   - Writing: in-app at once, always. An accountant's message gets delivery rows for every owner of the profile: APP
 *     SENT, PUSH and EMAIL decided as a broadcast's are (accountant-messages/channels.ts: devices, mute, mail choice, quiet
 *     hours 21:00-08:30), so the shipped `accountant_message` push and mail go out unchanged. A client's message gets the
 *     accountant's APP row, and push and mail at most once per 15 minutes per conversation (MUT-1732, kinds/accountant-notices.ts).
 *   - Reading: per person (`support_thread_reads`), so co-owners keep their own unread.
 * Audit: ids and codes only, never the text (ADR-470 d7).
 */
export const CONVERSATION_BODY_MAX = 2000;

/**
 * MUT-1952 / MUT-1984 (ADR-559): a client's message that asks the accountant for help with a refused issue. Urgent: the
 * accountant's push ignores quiet hours. Only a client writes one. `code` is the refusal's error code, `requestId` the
 * refused request's id (both shown to the accountant in the text the person wrote; kept here as ids for the audit).
 */
export interface AskForHelp {
  code: string;
  requestId: string | null;
}

export interface ThreadDeps {
  /** The caller's guarded store (their own threads, their own writes). */
  store: LedgerStore;
  /** Beneath the guard: the owners, the grants, the devices and mutes of the other side. */
  resolver: ResolverDeps;
  limiters: ThreadLimiters;
  events: ThreadEvents;
  logger: Pick<Logger, 'info'>;
  /** MUT-1563 (DOCUMENT_INQUIRIES): absent = off, and a document inquiry is nobody's (404). */
  inquiries?: boolean;
}

/** One policy per kind; a kind with none is 404. */
const POLICIES: Partial<Record<ConversationKind, ThreadKindPolicy<ConversationThreadRecord, ResolverDeps>>> = { accountant: ACCOUNTANT_POLICY, document_inquiry: DOCUMENT_INQUIRY_POLICY };

export const inquiryClosed = () => new ApiError('INQUIRY_CLOSED', 'This question is closed');

export interface WriteResult {
  thread: ConversationThreadRecord;
  message: SupportMessageRecord;
  /** When the other side's push and email wait for the morning; null when they go now (or there are none). */
  deferredUntil: Date | null;
}

/** The caller's access to a conversation, or 404 (not one, or not theirs). */
export async function conversationAccess(deps: ThreadDeps, threadId: string, userId: string, now: Date): Promise<{ thread: ConversationThreadRecord; access: ThreadAccess }> {
  const thread = await deps.store.support.getConversation(threadId);
  const policy = thread && (thread.kind !== 'document_inquiry' || deps.inquiries) ? POLICIES[thread.kind] : undefined;
  const access = thread && policy ? await policy.access(deps.resolver, thread, userId, now) : null;
  if (!thread || !access) throw new ApiError('NOT_FOUND', 'Not found');
  return { thread, access };
}

/** The accountant's thread with a client profile: found or opened. 404 unless they are on its accountant side. */
export async function openPairThread(deps: ThreadDeps, input: { accountantUserId: string; organizationId: string; locale: UserLocale; channel: SupportChannel; now: Date; requestId: string | null }): Promise<{ thread: ConversationThreadRecord; created: boolean }> {
  if (!(await accountantSideOf(deps.resolver, input.organizationId, input.now)).includes(input.accountantUserId)) throw new ApiError('NOT_FOUND', 'Not found');
  const opened = await deps.store.support.pairThread({ organizationId: input.organizationId, counterpartyUserId: input.accountantUserId, locale: input.locale, channel: input.channel, at: input.now });
  if (opened.created) await recordThreadAudit(deps, opened.thread, { action: 'thread.created', actorId: input.accountantUserId, requestId: input.requestId, metadata: { kind: 'accountant' } });
  return opened;
}

/**
 * MUT-1732: the accountants a client may start a conversation with on this profile: an ACTIVE grant whose holder is on
 * the accountant side now (the book readable for them), with no conversation yet. By grant id: the client never learns
 * the accountant's user id before a thread exists.
 */
export async function startableOf(deps: ThreadDeps, input: { organizationId: string; existing: readonly ConversationThreadRecord[]; now: Date }): Promise<Array<{ grantId: string; accountantName: string | null }>> {
  const grants = (await deps.resolver.store.accountantGrants.listByOrganization(input.organizationId)).filter((g) => g.status === 'ACTIVE' && g.accountantUserId !== null);
  if (grants.length === 0) return [];
  const side = new Set(await accountantSideOf(deps.resolver, input.organizationId, input.now));
  const talking = new Set(input.existing.filter((t) => t.kind === 'accountant').map((t) => t.counterpartyUserId));
  const open = grants.filter((g) => side.has(g.accountantUserId!) && !talking.has(g.accountantUserId!));
  const people = await Promise.all(open.map((g) => deps.resolver.store.users.getById(g.accountantUserId!)));
  return open.map((g, i) => ({ grantId: g.id, accountantName: people[i]?.displayName ?? null }));
}

/**
 * MUT-1732: a client (an owner of the profile) starts the conversation with one of its accountants: found or opened, as
 * the accountant's own open. 404 unless the caller owns the profile, the grant is ACTIVE on it, and its holder is on the
 * accountant side now.
 */
export async function clientOpensThread(deps: ThreadDeps, input: { userId: string; organizationId: string; grantId: string; locale: UserLocale; channel: SupportChannel; now: Date; requestId: string | null }): Promise<{ thread: ConversationThreadRecord; created: boolean }> {
  const notFound = () => new ApiError('NOT_FOUND', 'Not found');
  if (!(await ownedOrganizationsOf(deps.resolver.store, input.userId)).includes(input.organizationId)) throw notFound();
  const grant = (await deps.resolver.store.accountantGrants.listByOrganization(input.organizationId)).find((g) => g.id === input.grantId && g.status === 'ACTIVE' && g.accountantUserId !== null);
  if (!grant || !(await accountantSideOf(deps.resolver, input.organizationId, input.now)).includes(grant.accountantUserId!)) throw notFound();
  const opened = await deps.store.support.pairThread({ organizationId: input.organizationId, counterpartyUserId: grant.accountantUserId!, locale: input.locale, channel: input.channel, at: input.now });
  if (opened.created) await recordThreadAudit(deps, opened.thread, { action: 'thread.created', actorId: input.userId, requestId: input.requestId, metadata: { kind: 'accountant', by: 'client' } });
  return opened;
}

/** The accountant's thread with this profile, when there is one and they are on its accountant side. */
export async function findPairThread(deps: ThreadDeps, input: { accountantUserId: string; organizationId: string; now: Date }): Promise<ConversationThreadRecord> {
  if (!(await accountantSideOf(deps.resolver, input.organizationId, input.now)).includes(input.accountantUserId)) throw new ApiError('NOT_FOUND', 'Not found');
  const rows = await deps.store.support.listForProfile({ organizationId: input.organizationId, limit: 100, after: null });
  const thread = rows.find((t) => t.kind === 'accountant' && t.counterpartyUserId === input.accountantUserId);
  if (!thread) throw new ApiError('NOT_FOUND', 'Not found');
  return thread;
}

/** MUT-1714: `fileId` is a READY file this person uploaded to this thread and has not sent; `body` may then be empty. */
export interface WriteInput {
  userId: string;
  body: string;
  now: Date;
  requestId: string | null;
  retryAfter: (seconds: number) => void;
  help?: AskForHelp;
  fileId?: string | undefined;
  /** MUT-1563, in a document inquiry: the reasons an ask adds, the client's one-tap answer, the receipt the file became. */
  reasons?: readonly InquiryReason[];
  answerCode?: InquiryAnswer | undefined;
  filedReceiptId?: string | undefined;
}

export async function writeInThread(
  deps: ThreadDeps,
  thread: ConversationThreadRecord,
  access: ThreadAccess,
  input: WriteInput,
): Promise<WriteResult> {
  if (access.write === 'ended') throw new ApiError('THREAD_ENDED', 'This conversation has ended');
  if (thread.closedAt) throw inquiryClosed();
  return access.side === 'accountant' ? accountantWrites(deps, thread, input) : clientWrites(deps, thread, input);
}

async function accountantWrites(deps: ThreadDeps, thread: ConversationThreadRecord, input: WriteInput): Promise<WriteResult> {
  const owners = await clientSideOf(deps.resolver, thread.organizationId);
  await checkNotBlocked(deps.resolver.store, input.userId, owners);
  await checkRate(deps.limiters, thread.id, 'accountant', input.now, input.retryAfter);
  // ADR-747 d5: questions about records are exempt from the cadence; the monthly cap counts them instead.
  if (thread.kind !== 'document_inquiry' && startsConversation(await deps.store.support.messages(thread.id, { includeNotes: false }))) {
    await checkStarterCadence(deps.store, { accountantUserId: input.userId, organizationId: thread.organizationId, now: input.now });
  }
  const author = await deps.resolver.store.users.getById(input.userId);
  const written = await append(deps, thread, { authorKind: 'accountant', authorUserId: input.userId, authorName: (author?.displayName ?? '').slice(0, 120), body: input.body, now: input.now, fileId: input.fileId, reasons: input.reasons });
  const deferredUntil = await noticeOwners(deps, thread, written.message.id, input.userId, input.now, input.reasons !== undefined);
  await finish(deps, written, { side: 'accountant', actorId: input.userId, requestId: input.requestId, deferred: deferredUntil !== null, fileId: input.fileId });
  return { ...written, deferredUntil };
}

/**
 * The owners' delivery rows for an accountant's message; answers when their push and email go (null: now, or none).
 * `quietFollowUp` (MUT-1563: another reason on an open question): no push or email on a channel that carried this thread's
 * last one within 15 minutes.
 */
export async function noticeOwners(deps: ThreadDeps, thread: ConversationThreadRecord, messageId: string, accountantUserId: string, now: Date, quietFollowUp = false): Promise<Date | null> {
  const input = { userId: accountantUserId, now };
  // The owners' channels, exactly as a broadcast decides them for this accountant now (no template: no text to fill).
  const [book] = await resolveBooks(deps.resolver, [thread.organizationId], { accountantUserId: input.userId, bodies: null, sendAt: input.now, now: input.now });
  // MUT-1814: an owner who is also on the accountant side (the writer, another accountant) gets the app row only.
  const staff = await accountantStaffOf(deps.resolver, thread.organizationId);
  staff.add(input.userId);
  const covered = new Map(await Promise.all((quietFollowUp ? (book?.owners ?? []) : []).map(async (owner) => [owner.userId, await deps.store.accountantMessages.coveredNotices({ threadId: thread.id, recipientUserId: owner.userId, since: new Date(now.getTime() - CLIENT_NOTICE_WINDOW_MS) })] as const)));
  const rows: NewThreadDelivery[] = (book?.owners ?? []).flatMap((owner) => clientChannelsOnly(owner.channels, staff.has(owner.userId)).filter((p) => (p.channel !== 'PUSH' && p.channel !== 'EMAIL') || !covered.get(owner.userId)?.has(p.channel)).map((p) => ({ messageId, recipientUserId: owner.userId, channel: p.channel, status: p.status, reason: p.reason, notBefore: p.notBefore })));
  await deps.store.accountantMessages.recordDeliveries(rows, input.now);
  const waits = rows.filter((r) => r.status === 'PENDING' && r.notBefore !== null).map((r) => r.notBefore!.getTime());
  return waits.length > 0 ? new Date(Math.min(...waits)) : null;
}

async function clientWrites(deps: ThreadDeps, thread: ConversationThreadRecord, input: WriteInput): Promise<WriteResult> {
  await checkRate(deps.limiters, thread.id, 'client', input.now, input.retryAfter);
  const written = await append(deps, thread, { authorKind: 'person', authorUserId: input.userId, authorName: null, body: input.body, now: input.now, fileId: input.fileId, answerCode: input.answerCode, filedReceiptId: input.filedReceiptId });
  // MUT-1732: the accountant gets the app row, and push and mail at most once per 15 minutes per conversation, not in quiet hours.
  // MUT-1550: an office's client reaches its account manager, else the office owners; otherwise the conversation's accountant.
  const routed = (await routedSideOf(deps.resolver, thread.organizationId, input.now)).filter((r) => r.to !== 'holder' || r.userId === thread.counterpartyUserId || thread.kind === 'document_inquiry');
  const side = routed.map((r) => r.userId);
  for (const r of routed) deps.events.routed?.({ kind: 'message_reply', to: r.to });
  const plans = await Promise.all(side.map(async (recipientUserId) => ({ recipientUserId, plan: await noticePlanFor(deps, thread.id, recipientUserId, input.now, input.help !== undefined) })));
  await deps.store.accountantMessages.recordDeliveries(
    plans.flatMap(({ recipientUserId, plan }) => plan.rows.map((p) => ({ messageId: written.message.id, recipientUserId, channel: p.channel, status: p.status, reason: p.reason, notBefore: p.notBefore }))),
    input.now,
  );
  const sendableAt = nextSendableAt(input.now);
  const quiet = sendableAt.getTime() > input.now.getTime();
  for (const { plan } of plans) {
    for (const p of plan.rows) if (p.status === 'PENDING' && p.channel !== 'APP') deps.events.notice?.({ channel: p.channel === 'PUSH' ? 'push' : 'email', outcome: 'queued', deferred: p.notBefore !== null });
    for (const c of plan.coalesced) deps.events.notice?.({ channel: c === 'PUSH' ? 'push' : 'email', outcome: 'coalesced', deferred: quiet });
  }
  // The writer's quiet-hours line: a notice (new or already waiting) goes at 08:30.
  const notifies = plans.some(({ plan }) => plan.coalesced.length > 0 || plan.rows.some((p) => p.status === 'PENDING'));
  // MUT-1984: an urgent message's push goes now; only its mail waits, and the mail is not what the writer is told about.
  const deferredUntil = quiet && notifies && input.help === undefined ? sendableAt : null;
  await finish(deps, written, { side: 'client', actorId: input.userId, requestId: input.requestId, deferred: deferredUntil !== null, fileId: input.fileId, ...(input.help ? { help: input.help } : {}) });
  return { ...written, deferredUntil };
}

/** MUT-1732: the accountant's channels for a client's message now (kinds/accountant-notices.ts), read beneath the guard. */
async function noticePlanFor(deps: ThreadDeps, threadId: string, recipientUserId: string, now: Date, urgent: boolean): Promise<NoticePlan> {
  const { store } = deps.resolver;
  const [person, live, covered] = await Promise.all([
    store.users.getById(recipientUserId),
    deps.resolver.pushEnabled ? store.pushDevices.countLive(recipientUserId, now) : Promise.resolve(0),
    deps.store.accountantMessages.coveredNotices({ threadId, recipientUserId, since: new Date(now.getTime() - CLIENT_NOTICE_WINDOW_MS) }),
  ]);
  const facts = { active: !!person && person.status === 'ACTIVE' && person.closure === null, hasPush: live > 0, mailWanted: !!person && mailWanted(person.mailPrefs, 'accountantNotices'), hasEmail: !!person && person.email.length > 0 };
  return clientNoticePlan(facts, now, nextSendableAt(now), covered, urgent);
}

async function append(deps: ThreadDeps, thread: ConversationThreadRecord, input: { authorKind: 'accountant' | 'person'; authorUserId: string; authorName: string | null; body: string; now: Date; fileId: string | undefined; reasons?: readonly InquiryReason[] | undefined; answerCode?: InquiryAnswer | undefined; filedReceiptId?: string | undefined }) {
  const written = await deps.store.support
    .appendConversationMessage({
      threadId: thread.id,
      message: { authorKind: input.authorKind, authorUserId: input.authorUserId, kind: 'message', body: input.body, draftUsed: false, authorName: input.authorName, sendId: null, ...(input.reasons ? { reasons: [...input.reasons] } : {}), ...(input.answerCode ? { answerCode: input.answerCode } : {}), ...(input.filedReceiptId ? { filedReceiptId: input.filedReceiptId } : {}), createdAt: input.now },
      writerUserId: input.authorUserId,
      fileId: input.fileId,
    })
    // A file that is not this person's READY, unsent file of this thread: nothing was written; not found, as a stranger's is.
    .catch((err: unknown) => {
      if (err instanceof InquiryClosed) throw inquiryClosed();
      if (err instanceof ThreadFileUnavailable) throw new ApiError('NOT_FOUND', 'Not found');
      throw err;
    });
  if (!written) throw new ApiError('NOT_FOUND', 'Not found');
  return written;
}

async function finish(deps: ThreadDeps, written: { thread: ConversationThreadRecord; message: SupportMessageRecord }, input: { side: ThreadSide; actorId: string; requestId: string | null; deferred: boolean; fileId?: string | undefined; help?: AskForHelp }): Promise<void> {
  // MUT-1952: an Ask for help names the refusal's code and the request that was refused (ids and codes only, never the text).
  await recordThreadAudit(deps, written.thread, { action: 'thread.message', actorId: input.actorId, requestId: input.requestId, metadata: { senderKind: input.side, messageId: written.message.id, ...(input.help ? { askForHelp: 'true', errorCode: input.help.code, ...(input.help.requestId ? { refusedRequestId: input.help.requestId } : {}) } : {}) } });
  // MUT-1714: a message with a file: ids only, never the file's name.
  if (input.fileId) await recordThreadAudit(deps, written.thread, { action: 'thread.attachment', actorId: input.actorId, requestId: input.requestId, metadata: { threadId: written.thread.id, messageId: written.message.id, fileId: input.fileId } });
  deps.events.message({ from: input.side, deferred: input.deferred });
}

/** The caller read the thread up to now (MUT-1715: the accountant's send view reads the same thread read). */
export async function markThreadSeen(deps: ThreadDeps, thread: ConversationThreadRecord, userId: string, now: Date): Promise<void> {
  await deps.store.support.markRead({ threadId: thread.id, userId, at: now });
}

export async function recordThreadAudit(deps: ThreadDeps, thread: ConversationThreadRecord, input: { action: string; actorId: string; requestId: string | null; metadata: Record<string, string> }): Promise<void> {
  await deps.store.audit.append({ organizationId: thread.organizationId, actorType: 'USER', actorId: input.actorId, action: input.action, entityType: 'support_thread', entityId: thread.id, metadata: input.metadata, requestId: input.requestId });
}

/** The client's block of one accountant (and the unblock): the accountant must be on one of the client's profiles, or have been. */
export async function setAccountantBlock(deps: ThreadDeps, input: { userId: string; accountantUserId: string; blocked: boolean; now: Date; requestId: string | null }): Promise<void> {
  const owned = await ownedOrganizationsOf(deps.resolver.store, input.userId);
  const threads = (await Promise.all(owned.map((id) => deps.store.support.listForProfile({ organizationId: id, limit: 100, after: null })))).flat();
  const grants = (await Promise.all(owned.map((id) => deps.resolver.store.accountantGrants.listByOrganization(id)))).flat();
  const known = threads.some((t) => t.counterpartyUserId === input.accountantUserId) || grants.some((g) => g.accountantUserId === input.accountantUserId && g.status === 'ACTIVE');
  if (!known) throw new ApiError('NOT_FOUND', 'Not found');
  await deps.store.accountantMessages.setBlock({ recipientUserId: input.userId, accountantUserId: input.accountantUserId, blocked: input.blocked, at: input.now });
  const organizationId = threads.find((t) => t.counterpartyUserId === input.accountantUserId)?.organizationId ?? grants.find((g) => g.accountantUserId === input.accountantUserId)?.organizationId ?? owned[0];
  if (organizationId) {
    await deps.store.audit.append({ organizationId, actorType: 'USER', actorId: input.userId, action: input.blocked ? 'thread.blocked' : 'thread.unblocked', entityType: 'user', entityId: input.accountantUserId, metadata: {}, requestId: input.requestId });
  }
}

/** The profiles a person owns or co-owns, as the broadcast counts owners (memberships.listOwnersOf). */
export async function ownedOrganizationsOf(store: Pick<LedgerStore, 'memberships'>, userId: string): Promise<string[]> {
  const memberships = await store.memberships.listByUser(userId);
  const ids = memberships.map((m) => m.organizationId);
  if (ids.length === 0) return [];
  const owners = await store.memberships.listOwnersOf(ids);
  return [...new Set(owners.filter((o) => o.userId === userId).map((o) => o.organizationId))];
}
