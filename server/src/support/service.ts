import { ApiError } from '../errors.js';
import type { Logger } from '../logger.js';
import { ownedProfilesOf } from '../personal-profile.js';
import type { AuditActorType, JsonObject, LedgerStore, UserLocale } from '../repositories/ports.js';
import { replyBy, workingMinutesBetween, type SupportPriorityLevel } from './clock.js';
import { contextPackJson, contextPackOf } from './context-pack.js';
import { incidentLinkOf, priorityOf, type SupportCategory } from './priority.js';
import type { SupportCallKind, SupportCallOutcome, SupportChannel, SupportMessageRecord, SupportOutcome, SupportStatus, SupportThreadPatch, SupportThreadRecord } from './records.js';
import type { SupportSettingsRecord } from './settings.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): the desk's rules, shared by the person's, the public and the operator's routes.
 *
 *   - Opening a thread derives its priority from the category (D6) and its reply-by from the clock (D7).
 *   - A person's message on a thread that is not open (waiting on them, or closed) opens it again with a new reply-by:
 *     the promise starts over from that message. Closing clears on reopen; the first reply time stays (D7, D8).
 *   - The first staff reply sets `firstReplyAt`; a reply leaves the thread waiting on the person. A note changes nothing
 *     the person can see (not the status, not the last-message time).
 *   - Closing needs an outcome (409 SUPPORT_OUTCOME_REQUIRED).
 *   - A priority change recomputes the reply-by from when the current wait began (the thread's opening while it has no
 *     reply yet, else now).
 */
export const SUPPORT_BODY_MAX = 5000;
/** Operators read a thread at most once an hour into the audit (D4). */
export const SUPPORT_VIEW_AUDIT_WINDOW_MS = 3_600_000;

export type SupportStore = Pick<LedgerStore, 'support' | 'audit' | 'memberships' | 'organizations'>;

// ---- telemetry (D14) ---------------------------------------------------------------------------------------------

/**
 * The desk's product events: counts and codes only, never a message's text or an address. The API has no PostHog client
 * (observability/telemetry-gate.ts), so, as `receipt_ai_read`, the default sink is a structured log line with the
 * event's name; a PostHog sink plugs in here, behind the server telemetry gate, when one exists.
 */
export interface SupportEvents {
  threadOpened(event: { channel: SupportChannel; category: SupportCategory; has_context: boolean }): void;
  firstReply(event: { working_minutes: number; within_promise: boolean; priority: SupportPriorityLevel }): void;
  threadClosed(event: { outcome: SupportOutcome }): void;
  /** MUT-1244: staff asked for an AI draft; `refused` when it came back without text. */
  draftRequested(event: { refused: boolean }): void;
  /** MUT-1244: a reply was sent from an AI draft. */
  draftUsed(event: Record<string, never>): void;
  /** MUT-1245: staff offered a call (online, callback, or an on-site quote). */
  callOffered(event: { kind: SupportCallKind; exception: boolean }): void;
  /** MUT-1245: the person picked a callback time. Never the phone or the time. */
  callPicked(event: { kind: SupportCallKind }): void;
  /** MUT-1245: staff recorded how a call ended. */
  callOutcome(event: { kind: SupportCallKind; outcome: SupportCallOutcome }): void;
}

export function loggedSupportEvents(logger: Pick<Logger, 'info'>): SupportEvents {
  return {
    threadOpened: (e) => logger.info({ event: 'support_thread_opened', ...e }, 'support_thread_opened'),
    firstReply: (e) => logger.info({ event: 'support_first_reply', ...e }, 'support_first_reply'),
    threadClosed: (e) => logger.info({ event: 'support_thread_closed', ...e }, 'support_thread_closed'),
    draftRequested: (e) => logger.info({ event: 'support_draft_requested', ...e }, 'support_draft_requested'),
    draftUsed: () => logger.info({ event: 'support_draft_used' }, 'support_draft_used'),
    callOffered: (e) => logger.info({ event: 'support_call_offered', ...e }, 'support_call_offered'),
    callPicked: (e) => logger.info({ event: 'support_call_picked', ...e }, 'support_call_picked'),
    callOutcome: (e) => logger.info({ event: 'support_call_outcome', ...e }, 'support_call_outcome'),
  };
}

export const SILENT_SUPPORT_EVENTS: SupportEvents = { threadOpened: () => {}, firstReply: () => {}, threadClosed: () => {}, draftRequested: () => {}, draftUsed: () => {}, callOffered: () => {}, callPicked: () => {}, callOutcome: () => {} };

// ---- audit (D4) --------------------------------------------------------------------------------------------------

/** A person's personal profile, or null (an operator made before personal profiles, or a person with none). */
async function personalProfileOf(store: SupportStore, userId: string): Promise<string | null> {
  const owned = await ownedProfilesOf(store, userId);
  return owned.find((p) => p.personalOwnerUserId === userId)?.id ?? null;
}

/**
 * The organization a thread's audit rows belong to: its profile, else the requester's personal profile, else (MUT-1238
 * security review M2) the acting operator's own personal profile, so an operator's read or write on a thread with no
 * profile (a signed-out ask, mail from an unknown or unverified address) still leaves a row. AuditEvent.organizationId
 * is required; only a write with no operator and no profile at all goes unrecorded.
 */
async function auditOrganizationOf(store: SupportStore, thread: SupportThreadRecord, actorId: string | null): Promise<string | null> {
  if (thread.organizationId) return thread.organizationId;
  const requester = thread.userId ? await personalProfileOf(store, thread.userId) : null;
  if (requester) return requester;
  return actorId ? personalProfileOf(store, actorId) : null;
}

export async function auditSupport(
  store: SupportStore,
  thread: SupportThreadRecord,
  input: { action: string; actorType: AuditActorType; actorId: string | null; requestId: string | null; metadata?: JsonObject },
): Promise<void> {
  const organizationId = await auditOrganizationOf(store, thread, input.actorType === 'USER' ? input.actorId : null);
  if (!organizationId) return;
  await store.audit.append({ organizationId, actorType: input.actorType, actorId: input.actorId, action: input.action, entityType: 'support_thread', entityId: thread.id, metadata: input.metadata ?? {}, requestId: input.requestId });
}

/**
 * M2: a change to the desk itself (its settings, a saved reply, the name on an operator's replies), on the operator's
 * own personal profile, the way other operator actions with no profile are kept (operator/actions/partnerTerms.ts).
 * Codes and ids only: never a reply's text.
 */
export async function auditDesk(
  store: SupportStore,
  input: { action: string; operatorUserId: string; entityType: 'support_settings' | 'support_saved_reply' | 'support_name'; entityId: string | null; requestId: string | null; metadata?: JsonObject },
): Promise<void> {
  const organizationId = await personalProfileOf(store, input.operatorUserId);
  if (!organizationId) return;
  await store.audit.append({ organizationId, actorType: 'USER', actorId: input.operatorUserId, action: input.action, entityType: input.entityType, entityId: input.entityId, metadata: input.metadata ?? {}, requestId: input.requestId });
}

/** An operator's read of a thread, at most once an hour per operator and thread (D4). */
export async function auditOperatorView(store: SupportStore, thread: SupportThreadRecord, operatorUserId: string, now: Date, requestId: string | null): Promise<void> {
  const claimed = await store.support.claimView({ threadId: thread.id, operatorUserId, at: now, since: new Date(now.getTime() - SUPPORT_VIEW_AUDIT_WINDOW_MS) });
  if (claimed) await auditSupport(store, thread, { action: 'support.thread.viewed', actorType: 'USER', actorId: operatorUserId, requestId });
}

// ---- writes ------------------------------------------------------------------------------------------------------

export interface OpenThreadInput {
  userId: string | null;
  requesterEmail: string | null;
  organizationId: string | null;
  locale: UserLocale;
  category: SupportCategory;
  body: string;
  channel: SupportChannel;
  /** What the client sent as `context` (undefined = nothing, null = removed by the person). */
  context: unknown;
  /** The server's own lines (D5). */
  plan: string | null;
  now: Date;
  /** MUT-1242: the Message-ID of the mail that opened it. */
  externalId?: string | null;
  /** MUT-1242: opened by mail whose sender did not match the thread its token belongs to. */
  unverifiedSender?: boolean;
}

export async function openThread(store: SupportStore, events: SupportEvents, input: OpenThreadInput): Promise<{ thread: SupportThreadRecord; message: SupportMessageRecord }> {
  const settings = await store.support.settings();
  const priority = priorityOf(input.category);
  const context = contextPackJson(contextPackOf(input.context, { plan: input.plan, locale: input.locale }));
  const created = await store.support.createThread({
    thread: {
      userId: input.userId,
      organizationId: input.organizationId,
      requesterEmail: input.requesterEmail,
      locale: input.locale,
      category: input.category,
      priority,
      channel: input.channel,
      context,
      replyBy: replyBy(input.now, priority, settings),
      lastMessageAt: input.now,
      incidentLink: incidentLinkOf(input.category),
      createdAt: input.now,
      ...(input.unverifiedSender ? { unverifiedSender: true } : {}),
    },
    message: { authorKind: 'person', authorUserId: input.userId, kind: 'message', body: input.body, draftUsed: false, externalId: input.externalId ?? null, createdAt: input.now },
  });
  events.threadOpened({ channel: input.channel, category: input.category, has_context: context !== null && Object.keys(context).some((k) => k !== 'plan' && k !== 'locale') });
  return created;
}

/**
 * A person's message. Reopening a CLOSED thread from the app rotates its reply token (MUT-1242: the mail the old token
 * rode in no longer reaches it); a reply that came by mail, through that token, keeps it.
 */
export async function personWrites(
  store: SupportStore,
  thread: SupportThreadRecord,
  input: { userId: string | null; body: string; now: Date; externalId?: string | null; keepReplyToken?: boolean },
): Promise<{ thread: SupportThreadRecord; message: SupportMessageRecord }> {
  const patch: SupportThreadPatch = { lastMessageAt: input.now, personSeenAt: input.now };
  if (thread.status !== 'open') {
    const settings = await store.support.settings();
    Object.assign(patch, { status: 'open', outcome: null, closedAt: null, replyBy: replyBy(input.now, thread.priority, settings), nudgedAt: null, lateNudgedAt: null } satisfies SupportThreadPatch);
    if (thread.status === 'closed' && !input.keepReplyToken) patch.replyTokenHash = null;
  }
  const result = await store.support.appendMessage({ threadId: thread.id, message: { authorKind: 'person', authorUserId: input.userId, kind: 'message', body: input.body, draftUsed: false, externalId: input.externalId ?? null, createdAt: input.now }, patch });
  if (!result) throw new ApiError('NOT_FOUND', 'Not found');
  return result;
}

export async function staffWrites(
  store: SupportStore,
  events: SupportEvents,
  thread: SupportThreadRecord,
  input: { kind: 'reply' | 'note'; body: string; operatorUserId: string; draftUsed: boolean; now: Date },
): Promise<{ thread: SupportThreadRecord; message: SupportMessageRecord }> {
  const patch: SupportThreadPatch = input.kind === 'reply' ? staffReplyPatch(thread, input.now) : {};
  const result = await store.support.appendMessage({ threadId: thread.id, message: { authorKind: 'staff', authorUserId: input.operatorUserId, kind: input.kind, body: input.body, draftUsed: input.draftUsed, createdAt: input.now }, patch });
  if (!result) throw new ApiError('NOT_FOUND', 'Not found');
  if (input.kind === 'reply' && input.draftUsed) events.draftUsed({});
  if (input.kind === 'reply') await firstReplyCounted(store, events, thread, input.now);
  return result;
}

/** What a staff reply does to its thread: waiting on the person, last message now, and the first reply's time once. */
export function staffReplyPatch(thread: SupportThreadRecord, now: Date): SupportThreadPatch {
  return { lastMessageAt: now, status: 'waiting_on_person', closedAt: null, outcome: null, ...(thread.firstReplyAt === null ? { firstReplyAt: now } : {}) };
}

/** D14: the first staff reply's event, when this reply was it. */
export async function firstReplyCounted(store: SupportStore, events: SupportEvents, thread: SupportThreadRecord, now: Date): Promise<void> {
  if (thread.firstReplyAt !== null) return;
  const settings = await store.support.settings();
  events.firstReply({ working_minutes: workingMinutesBetween(thread.createdAt, now, settings), within_promise: now.getTime() <= thread.replyBy.getTime(), priority: thread.priority });
}

export async function setStatus(
  store: SupportStore,
  events: SupportEvents,
  thread: SupportThreadRecord,
  input: { status: SupportStatus; outcome: SupportOutcome | null; now: Date },
): Promise<SupportThreadRecord> {
  if (input.status === 'closed' && !input.outcome) throw new ApiError('SUPPORT_OUTCOME_REQUIRED', 'Choose how the thread ended before closing it');
  const patch: SupportThreadPatch = { status: input.status };
  if (input.status === 'closed') Object.assign(patch, { outcome: input.outcome, closedAt: input.now } satisfies SupportThreadPatch);
  else Object.assign(patch, { outcome: null, closedAt: null } satisfies SupportThreadPatch);
  if (input.status === 'open' && thread.status !== 'open') {
    const settings = await store.support.settings();
    Object.assign(patch, { replyBy: replyBy(input.now, thread.priority, settings), nudgedAt: null, lateNudgedAt: null } satisfies SupportThreadPatch);
    if (thread.status === 'closed') patch.replyTokenHash = null;
  }
  const updated = await store.support.updateThread(thread.id, patch, input.now);
  if (!updated) throw new ApiError('NOT_FOUND', 'Not found');
  if (input.status === 'closed' && thread.status !== 'closed') events.threadClosed({ outcome: input.outcome! });
  return updated;
}

export async function setPriority(store: SupportStore, thread: SupportThreadRecord, priority: SupportPriorityLevel, now: Date): Promise<SupportThreadRecord> {
  if (priority === thread.priority) return thread;
  const settings: SupportSettingsRecord = await store.support.settings();
  const from = thread.firstReplyAt === null ? thread.createdAt : now;
  const updated = await store.support.updateThread(thread.id, { priority, replyBy: replyBy(from, priority, settings), nudgedAt: null, lateNudgedAt: null }, now);
  if (!updated) throw new ApiError('NOT_FOUND', 'Not found');
  return updated;
}
