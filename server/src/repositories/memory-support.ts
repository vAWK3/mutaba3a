import { randomUUID } from 'node:crypto';
import { defaultSupportSettings, type SupportSettingsRecord } from '../support/settings.js';
import { InquiryClosed, inquiryKey, ThreadFileUnavailable, type InquirySubject, type OpenInquiryInput, type ConversationThreadRecord, type SupportCallRecord, type SupportMessageFileRecord, type SupportMessageRecord, type SupportRepository, type SupportSavedReplyRecord, type SupportThreadRecord, type UnreadThreadRow } from '../support/records.js';
import type { UserRecord } from './ports.js';

const copyThread = (t: SupportThreadRecord): SupportThreadRecord => ({ ...t, context: t.context ? structuredClone(t.context) : null });
const copyMessage = (m: SupportMessageRecord): SupportMessageRecord => ({ ...m, reasons: [...(m.reasons ?? [])], answerCode: m.answerCode ?? null, filedReceiptId: m.filedReceiptId ?? null });
const copyConversation = (t: ConversationThreadRecord): ConversationThreadRecord => ({ ...t, reasons: [...t.reasons], subjectLabel: t.subjectLabel ? { ...t.subjectLabel } : null });
const byNewest = (a: { createdAt: Date; id: string }, b: { createdAt: Date; id: string }) => b.createdAt.getTime() - a.createdAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0);
const copyReply = (r: SupportSavedReplyRecord): SupportSavedReplyRecord => ({ ...r, body: { ...r.body } });
const copySettings = (s: SupportSettingsRecord): SupportSettingsRecord => ({ ...s, workingDays: [...s.workingDays], holidays: [...s.holidays], callAllowance: { ...s.callAllowance } });
const copyCall = (c: SupportCallRecord): SupportCallRecord => ({ ...c, slots: c.slots.map((d) => new Date(d.getTime())) });

const byReplyByThenId = (a: SupportThreadRecord, b: SupportThreadRecord) => a.replyBy.getTime() - b.replyBy.getTime() || a.id.localeCompare(b.id);
const byLatestThenId = (a: SupportThreadRecord, b: SupportThreadRecord) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime() || b.id.localeCompare(a.id);

/**
 * MUT-1240: the support desk in memory, one definition with the Postgres one (prisma-support.ts). MUT-1711 (ADR-508):
 * conversations (the other thread kinds) live in their own map, so no desk method can see one; their messages share
 * the messages map, by thread id.
 */
export class MemorySupport implements SupportRepository {
  readonly #threads = new Map<string, SupportThreadRecord>();
  readonly #conversations = new Map<string, ConversationThreadRecord>();
  readonly #reads = new Map<string, Date>();
  /** MUT-1714: the files on conversation messages, by file id. */
  readonly #files = new Map<string, SupportMessageFileRecord>();
  readonly #messages = new Map<string, SupportMessageRecord[]>();
  readonly #replies = new Map<string, SupportSavedReplyRecord>();
  readonly #views = new Map<string, Date>();
  readonly #supportNames = new Map<string, string | null>();
  readonly #calls = new Map<string, SupportCallRecord>();
  #settings: SupportSettingsRecord | null = null;
  readonly #person: (id: string) => UserRecord | undefined;
  readonly #people: () => Iterable<UserRecord>;
  /** MUT-1732: a profile's name (the accountant's inbox rows carry it, as Postgres joins it). */
  readonly #organizationName: (id: string) => string | undefined;

  /** MUT-1563: an inquiry's count on the month's ACCT_MESSAGES, all or nothing; the scheduled sends hold their part. */
  readonly #countInquiry: (input: OpenInquiryInput, entityKey: string) => { used: number; cap: number } | null;

  constructor(person: (id: string) => UserRecord | undefined, people: () => Iterable<UserRecord> = () => [], organizationName: (id: string) => string | undefined = () => undefined, countInquiry: (input: OpenInquiryInput, entityKey: string) => { used: number; cap: number } | null = () => null) {
    this.#countInquiry = countInquiry;
    this.#person = person;
    this.#people = people;
    this.#organizationName = organizationName;
  }

  createThread: SupportRepository['createThread'] = async ({ thread, message }) => {
    const row: SupportThreadRecord = { ...thread, id: randomUUID(), status: 'open', outcome: null, ownerId: null, firstReplyAt: null, personSeenAt: null, nudgedAt: null, lateNudgedAt: null, closedAt: null, replyTokenHash: null, unverifiedSender: thread.unverifiedSender ?? false, updatedAt: thread.createdAt };
    const first: SupportMessageRecord = { ...message, externalId: message.externalId ?? null, authorName: message.authorName ?? null, sendId: message.sendId ?? null, id: randomUUID(), threadId: row.id };
    this.#threads.set(row.id, row);
    this.#messages.set(row.id, [first]);
    return { thread: copyThread(row), message: copyMessage(first) };
  };

  getThread: SupportRepository['getThread'] = async (id) => {
    const row = this.#threads.get(id);
    return row ? copyThread(row) : null;
  };

  listMine: SupportRepository['listMine'] = async ({ userId, limit, after }) =>
    [...this.#threads.values()]
      .filter((t) => t.userId === userId)
      .sort(byLatestThenId)
      .filter((t) => !after || t.lastMessageAt.getTime() < after.lastMessageAt.getTime() || (t.lastMessageAt.getTime() === after.lastMessageAt.getTime() && t.id < after.id))
      .slice(0, limit)
      .map(copyThread);

  hasUnreadReply: SupportRepository['hasUnreadReply'] = async (userId) =>
    [...this.#threads.values()].some(
      (t) => t.userId === userId && (this.#messages.get(t.id) ?? []).some((m) => m.authorKind === 'staff' && m.kind === 'reply' && (t.personSeenAt === null || m.createdAt.getTime() > t.personSeenAt.getTime())),
    );

  queue: SupportRepository['queue'] = async ({ ownerId, unassigned, priority, statuses, limit, after }) =>
    [...this.#threads.values()]
      .filter((t) => statuses.includes(t.status))
      .filter((t) => (ownerId === undefined || t.ownerId === ownerId) && (!unassigned || t.ownerId === null) && (priority === undefined || t.priority === priority))
      .sort(byReplyByThenId)
      .filter((t) => !after || t.replyBy.getTime() > after.replyBy.getTime() || (t.replyBy.getTime() === after.replyBy.getTime() && t.id > after.id))
      .slice(0, limit)
      .map(copyThread);

  messages: SupportRepository['messages'] = async (threadId, { includeNotes }) =>
    (this.#messages.get(threadId) ?? []).filter((m) => includeNotes || m.kind !== 'note').map(copyMessage);

  appendMessage: SupportRepository['appendMessage'] = async ({ threadId, message, patch }) => {
    const thread = this.#threads.get(threadId);
    if (!thread) return null;
    const row: SupportMessageRecord = { ...message, externalId: message.externalId ?? null, authorName: message.authorName ?? null, sendId: message.sendId ?? null, id: randomUUID(), threadId };
    this.#messages.get(threadId)!.push(row);
    const updated = { ...thread, ...patch, updatedAt: message.createdAt };
    this.#threads.set(threadId, updated);
    return { thread: copyThread(updated), message: copyMessage(row) };
  };

  byReplyTokenHash: SupportRepository['byReplyTokenHash'] = async (hash) => {
    const row = [...this.#threads.values()].find((t) => t.replyTokenHash === hash);
    return row ? copyThread(row) : null;
  };

  externalIdSeen: SupportRepository['externalIdSeen'] = async (externalId) => [...this.#messages.values()].some((list) => list.some((m) => m.externalId === externalId));

  updateThread: SupportRepository['updateThread'] = async (id, patch, at) => {
    const thread = this.#threads.get(id);
    if (!thread) return null;
    const updated = { ...thread, ...patch, updatedAt: at };
    this.#threads.set(id, updated);
    return copyThread(updated);
  };

  claimView: SupportRepository['claimView'] = async ({ threadId, operatorUserId, at, since }) => {
    const key = `${threadId}:${operatorUserId}`;
    const last = this.#views.get(key);
    if (last && last.getTime() > since.getTime()) return false;
    this.#views.set(key, at);
    return true;
  };

  settings: SupportRepository['settings'] = async () => copySettings(this.#settings ?? defaultSupportSettings());

  saveSettings: SupportRepository['saveSettings'] = async (input, at) => {
    this.#settings = { ...input, workingDays: [...input.workingDays], holidays: [...input.holidays], callAllowance: { ...input.callAllowance }, updatedAt: at };
    return copySettings(this.#settings);
  };

  savedReplies: SupportRepository['savedReplies'] = async () => [...this.#replies.values()].sort((a, b) => a.title.localeCompare(b.title) || a.id.localeCompare(b.id)).map(copyReply);

  createSavedReply: SupportRepository['createSavedReply'] = async ({ title, body, at }) => {
    const row: SupportSavedReplyRecord = { id: randomUUID(), title, body: { ...body }, createdAt: at, updatedAt: at };
    this.#replies.set(row.id, row);
    return copyReply(row);
  };

  deleteSavedReply: SupportRepository['deleteSavedReply'] = async (id) => this.#replies.delete(id);

  staffNames: SupportRepository['staffNames'] = async (userIds) =>
    userIds.flatMap((userId) => {
      const user = this.#person(userId);
      return user ? [{ userId, supportName: this.#supportNames.get(userId) ?? null, displayName: user.displayName, email: user.email }] : [];
    });

  setSupportName: SupportRepository['setSupportName'] = async (userId, name) => {
    this.#supportNames.set(userId, name);
  };

  operators: SupportRepository['operators'] = async () =>
    [...this.#people()]
      .filter((u) => u.operatorAt !== null && u.status === 'ACTIVE')
      .map((u) => ({ userId: u.id, email: u.email, locale: u.locale }))
      .sort((a, b) => a.email.localeCompare(b.email));

  nudgeCandidates: SupportRepository['nudgeCandidates'] = async () =>
    [...this.#threads.values()].filter((t) => t.status === 'open' && (t.nudgedAt === null || t.lateNudgedAt === null)).sort(byReplyByThenId).map(copyThread);

  claimNudge: SupportRepository['claimNudge'] = async ({ threadId, stage, at }) => {
    const thread = this.#threads.get(threadId);
    if (!thread || thread.status !== 'open') return false;
    if (stage === 'due_soon') {
      if (thread.nudgedAt !== null) return false;
      thread.nudgedAt = at;
      return true;
    }
    if (thread.lateNudgedAt !== null) return false;
    thread.lateNudgedAt = at;
    thread.nudgedAt ??= at;
    return true;
  };

  metricRows: SupportRepository['metricRows'] = async ({ from, to }) => {
    const inRange = (d: Date) => d.getTime() >= from.getTime() && d.getTime() < to.getTime();
    const threads = [...this.#threads.values()];
    return {
      opened: threads.filter((t) => inRange(t.createdAt)).map(({ createdAt, channel, category, priority, replyBy, firstReplyAt }) => ({ createdAt, channel, category, priority, replyBy, firstReplyAt })),
      closedOutcomes: threads.flatMap((t) => (t.status === 'closed' && t.outcome !== null && t.closedAt !== null && inRange(t.closedAt) ? [t.outcome] : [])),
      staffReplies: [...this.#messages.values()].flat().filter((m) => m.kind === 'reply' && m.authorKind === 'staff' && inRange(m.createdAt)).length,
    };
  };

  /** Account closure (M3): the person's threads, and every thread asked from their address; the postgres purge does the same. */
  forgetPerson(userId: string, email: string): void {
    const address = email.trim().toLowerCase();
    // MUT-1711: a conversation stays with its profile; the person's reads go, and an accountant leaves their threads (SET NULL).
    for (const key of [...this.#reads.keys()]) if (key.endsWith(`:${userId}`)) this.#reads.delete(key);
    for (const t of this.#conversations.values()) if (t.counterpartyUserId === userId) t.counterpartyUserId = null;
    for (const f of this.#files.values()) if (f.uploadedByUserId === userId) f.uploadedByUserId = null;
    // MUT-1715: a message they wrote stays without them (support_messages.authorUserId SET NULL).
    for (const list of this.#messages.values()) for (const m of list) if (m.authorUserId === userId) m.authorUserId = null;
    for (const t of [...this.#threads.values()]) {
      if (t.userId !== userId && t.requesterEmail?.toLowerCase() !== address) continue;
      this.#forgetThread(t.id);
    }
  }

  /** A thread's messages, reads and calls go with it (ON DELETE CASCADE in Postgres). */
  #forgetThread(id: string): void {
    this.#threads.delete(id);
    this.#messages.delete(id);
    for (const key of [...this.#views.keys()]) if (key.startsWith(`${id}:`)) this.#views.delete(key);
    for (const call of [...this.#calls.values()]) if (call.threadId === id) this.#calls.delete(call.id);
  }

  purgeBefore: SupportRepository['purgeBefore'] = async (cutoff) => {
    const gone = [...this.#threads.values()].filter((t) => t.lastMessageAt.getTime() < cutoff.getTime());
    for (const t of gone) this.#forgetThread(t.id);
    return gone.length;
  };

  offerCall: SupportRepository['offerCall'] = async ({ threadId, message, patch, call }) => {
    const appended = await this.appendMessage({ threadId, message, patch });
    if (!appended) return null;
    const row: SupportCallRecord = {
      ...call,
      slots: call.slots.map((d) => new Date(d.getTime())).sort((a, b) => a.getTime() - b.getTime()),
      id: randomUUID(),
      threadId,
      messageId: appended.message.id,
      status: 'offered',
      pickedAt: null,
      slotAt: null,
      phone: null,
      outcomeNote: null,
      remindedAt: null,
      updatedAt: call.createdAt,
    };
    this.#calls.set(row.id, row);
    return { ...appended, call: copyCall(row) };
  };

  getCall: SupportRepository['getCall'] = async (id) => {
    const row = this.#calls.get(id);
    return row ? copyCall(row) : null;
  };

  callsOf: SupportRepository['callsOf'] = async (threadId) =>
    [...this.#calls.values()]
      .filter((c) => c.threadId === threadId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .map(copyCall);

  updateCall: SupportRepository['updateCall'] = async (id, patch, { at, from }) => {
    const row = this.#calls.get(id);
    if (!row || !from.includes(row.status)) return null;
    const updated = { ...row, ...patch, updatedAt: at };
    this.#calls.set(id, updated);
    return copyCall(updated);
  };

  countCallsOffered: SupportRepository['countCallsOffered'] = async ({ userId, from, to }) =>
    [...this.#calls.values()].filter(
      (c) =>
        (c.kind === 'online' || c.kind === 'callback') &&
        c.status !== 'cancelled' &&
        !c.exception &&
        c.createdAt.getTime() >= from.getTime() &&
        c.createdAt.getTime() < to.getTime() &&
        this.#threads.get(c.threadId)?.userId === userId,
    ).length;

  callReminderCandidates: SupportRepository['callReminderCandidates'] = async ({ from, to }) =>
    [...this.#calls.values()]
      .filter((c) => c.status === 'booked' && c.remindedAt === null && c.slotAt !== null && c.slotAt.getTime() >= from.getTime() && c.slotAt.getTime() <= to.getTime())
      .sort((a, b) => a.slotAt!.getTime() - b.slotAt!.getTime())
      .map(copyCall);

  claimCallReminder: SupportRepository['claimCallReminder'] = async ({ callId, at }) => {
    const row = this.#calls.get(callId);
    if (!row || row.status !== 'booked' || row.remindedAt !== null) return false;
    row.remindedAt = at;
    return true;
  };

  // ---- MUT-1711 (ADR-508): conversations ----

  createConversation: SupportRepository['createConversation'] = async (input) => {
    const row: ConversationThreadRecord = {
      id: randomUUID(),
      kind: input.kind,
      organizationId: input.organizationId,
      counterpartyUserId: input.counterpartyUserId,
      subjectType: input.subjectType ?? null,
      subjectId: input.subjectId ?? null,
      parentThreadId: input.parentThreadId ?? null,
      closedAt: null,
      closedByUserId: null,
      reasons: [],
      subjectLabel: null,
      locale: input.locale,
      channel: input.channel,
      lastMessageAt: input.at,
      createdAt: input.at,
      updatedAt: input.at,
    };
    this.#conversations.set(row.id, row);
    this.#messages.set(row.id, []);
    return copyConversation(row);
  };

  #openInquiryOf(organizationId: string, subject: InquirySubject): ConversationThreadRecord | undefined {
    return [...this.#conversations.values()].find((t) => t.kind === 'document_inquiry' && t.closedAt === null && t.organizationId === organizationId && t.subjectType === subject.type && t.subjectId === subject.id);
  }

  openInquiry: SupportRepository['openInquiry'] = async (input) => {
    const found = this.#openInquiryOf(input.organizationId, input.subject);
    if (found) return { kind: 'exists', thread: copyConversation(found) };
    const id = randomUUID();
    const capped = this.#countInquiry(input, `inquiry:${id}`);
    if (capped) return { kind: 'over_cap', ...capped };
    const thread: ConversationThreadRecord = { id, kind: 'document_inquiry', organizationId: input.organizationId, counterpartyUserId: input.accountantUserId, subjectType: input.subject.type, subjectId: input.subject.id, parentThreadId: null, closedAt: null, closedByUserId: null, reasons: [...input.reasons], subjectLabel: { ...input.label }, locale: input.locale, channel: input.channel, lastMessageAt: input.at, createdAt: input.at, updatedAt: input.at };
    const message: SupportMessageRecord = { id: randomUUID(), threadId: id, authorKind: 'accountant', authorUserId: input.accountantUserId, kind: 'message', body: input.body, draftUsed: false, externalId: null, authorName: input.accountantName, sendId: null, reasons: [...input.reasons], createdAt: input.at };
    this.#conversations.set(id, thread);
    this.#messages.set(id, [message]);
    await this.markRead({ threadId: id, userId: input.accountantUserId, at: input.at });
    return { kind: 'opened', thread: copyConversation(thread), message: copyMessage(message) };
  };

  addInquiryReasons: SupportRepository['addInquiryReasons'] = async (threadId, reasons) => {
    const thread = this.#conversations.get(threadId);
    if (thread?.kind === 'document_inquiry') this.#conversations.set(threadId, { ...thread, reasons: [...new Set([...thread.reasons, ...reasons])] });
  };

  closeInquiry: SupportRepository['closeInquiry'] = async ({ threadId, userId, at }) => {
    const thread = this.#conversations.get(threadId);
    if (thread?.kind !== 'document_inquiry' || thread.closedAt !== null) return null;
    const closed = { ...thread, closedAt: at, closedByUserId: userId, updatedAt: at };
    this.#conversations.set(threadId, closed);
    return copyConversation(closed);
  };

  inquiriesOf: SupportRepository['inquiriesOf'] = async (organizationId, subject) =>
    [...this.#conversations.values()]
      .filter((t) => t.kind === 'document_inquiry' && t.organizationId === organizationId && t.subjectType === subject.type && t.subjectId === subject.id)
      .sort(byNewest)
      .map(copyConversation);

  openInquiriesFor: SupportRepository['openInquiriesFor'] = async (organizationId, subjects) => {
    const out: Awaited<ReturnType<SupportRepository['openInquiriesFor']>> = new Map();
    for (const subject of subjects) {
      const thread = this.#openInquiryOf(organizationId, subject);
      if (thread) out.set(inquiryKey(subject), { threadId: thread.id, state: (this.#messages.get(thread.id) ?? []).findLast((m) => m.authorKind !== 'system')?.authorKind === 'person' ? 'answered' : 'open' });
    }
    return out;
  };

  pairThread: SupportRepository['pairThread'] = async ({ organizationId, counterpartyUserId, locale, channel, at }) => {
    const found = [...this.#conversations.values()].find((t) => t.kind === 'accountant' && t.organizationId === organizationId && t.counterpartyUserId === counterpartyUserId);
    if (found) return { thread: copyConversation(found), created: false };
    return { thread: await this.createConversation({ kind: 'accountant', organizationId, counterpartyUserId, locale, channel, at }), created: true };
  };

  getConversation: SupportRepository['getConversation'] = async (id) => {
    const row = this.#conversations.get(id);
    return row ? copyConversation(row) : null;
  };

  listForProfile: SupportRepository['listForProfile'] = async ({ organizationId, kinds, limit, after }) =>
    [...this.#conversations.values()]
      .filter((t) => t.organizationId === organizationId && (!kinds || kinds.includes(t.kind)))
      .sort((a, b) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime() || (a.id < b.id ? 1 : a.id > b.id ? -1 : 0))
      .filter((t) => !after || t.lastMessageAt.getTime() < after.lastMessageAt.getTime() || (t.lastMessageAt.getTime() === after.lastMessageAt.getTime() && t.id < after.id))
      .slice(0, limit)
      .map(copyConversation);

  #unreadFor(threadId: string, userId: string, authorKinds: readonly string[]): number {
    const seen = this.#reads.get(`${threadId}:${userId}`);
    return (this.#messages.get(threadId) ?? []).filter((m) => authorKinds.includes(m.authorKind) && (!seen || m.createdAt.getTime() > seen.getTime())).length;
  }

  listForAccountant: SupportRepository['listForAccountant'] = async ({ accountantUserId, organizationIds, kinds = ['accountant'], limit, after }) => {
    const key = (r: { unread: boolean; t: ConversationThreadRecord }) => [r.unread ? 1 : 0, r.t.lastMessageAt.getTime(), r.t.id] as const;
    const before = (a: readonly [number, number, string], b: readonly [number, number, string]) => a[0] < b[0] || (a[0] === b[0] && (a[1] < b[1] || (a[1] === b[1] && a[2] < b[2])));
    const anchor = after ? ([after.unread ? 1 : 0, after.lastMessageAt.getTime(), after.id] as const) : null;
    return [...this.#conversations.values()]
      .filter((t) => kinds.includes(t.kind) && t.counterpartyUserId === accountantUserId && organizationIds.includes(t.organizationId))
      .map((t) => ({ t, unread: this.#unreadFor(t.id, accountantUserId, ['person']) > 0 }))
      .sort((a, b) => (before(key(a), key(b)) ? 1 : before(key(b), key(a)) ? -1 : 0))
      .filter((r) => !anchor || before(key(r), anchor))
      .slice(0, limit)
      .map((r) => ({ thread: copyConversation(r.t), unread: r.unread, profileName: this.#organizationName(r.t.organizationId) ?? '', lastFrom: this.#lastFrom(r.t.id) }));
  };

  #lastFrom(threadId: string): 'client' | 'accountant' {
    return (this.#messages.get(threadId) ?? []).findLast((m) => m.kind === 'message')?.authorKind === 'accountant' ? 'accountant' : 'client';
  };

  appendConversationMessage: SupportRepository['appendConversationMessage'] = async ({ threadId, message, writerUserId, fileId }) => {
    const thread = this.#conversations.get(threadId);
    if (!thread) return null;
    if (thread.closedAt) throw new InquiryClosed();
    const list = this.#messages.get(threadId)!;
    if (message.id && list.some((m) => m.id === message.id)) throw new Error('duplicate message id');
    // MUT-1714: a READY file this person uploaded to this thread and left unsent; checked before anything is written.
    const file = fileId ? this.#files.get(fileId) : undefined;
    if (fileId && (!file || file.threadId !== threadId || file.messageId !== null || file.status !== 'READY' || file.uploadedByUserId !== writerUserId)) throw new ThreadFileUnavailable();
    const row: SupportMessageRecord = { ...message, externalId: message.externalId ?? null, authorName: message.authorName ?? null, sendId: message.sendId ?? null, id: message.id ?? randomUUID(), threadId };
    list.push(row);
    if (file) file.messageId = row.id;
    list.sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0));
    const updated = { ...thread, lastMessageAt: message.createdAt.getTime() > thread.lastMessageAt.getTime() ? message.createdAt : thread.lastMessageAt, updatedAt: message.createdAt };
    this.#conversations.set(threadId, updated);
    if (writerUserId) await this.markRead({ threadId, userId: writerUserId, at: message.createdAt });
    return { thread: copyConversation(updated), message: copyMessage(row) };
  };

  markRead: SupportRepository['markRead'] = async ({ threadId, userId, at }) => {
    const key = `${threadId}:${userId}`;
    const seen = this.#reads.get(key);
    if (!seen || seen.getTime() < at.getTime()) this.#reads.set(key, at);
  };

  readsOf: SupportRepository['readsOf'] = async (userId, threadIds) =>
    new Map(threadIds.flatMap((id) => {
      const seen = this.#reads.get(`${id}:${userId}`);
      return seen ? [[id, seen] as const] : [];
    }));

  unreadByProfile: SupportRepository['unreadByProfile'] = async ({ userId, organizationIds, authorKinds, kinds = ['accountant'] }) => {
    const counts = new Map<string, number>();
    for (const t of this.#conversations.values()) {
      if (!kinds.includes(t.kind) || t.closedAt || !organizationIds.includes(t.organizationId)) continue;
      const n = this.#unreadFor(t.id, userId, authorKinds);
      if (n > 0) counts.set(t.organizationId, (counts.get(t.organizationId) ?? 0) + n);
    }
    return [...counts].map(([organizationId, count]) => ({ organizationId, count }));
  };

  unreadThreadsOf: SupportRepository['unreadThreadsOf'] = async ({ userId, organizationId, kinds, authorKinds }) => {
    const rows: UnreadThreadRow[] = [];
    for (const t of this.#conversations.values()) {
      if (t.organizationId !== organizationId || !kinds.includes(t.kind)) continue;
      const answeredAt = t.kind === 'document_inquiry' ? (t.closedAt ? Infinity : Math.max(0, ...(this.#messages.get(t.id) ?? []).filter((m) => m.authorKind === 'person').map((m) => m.createdAt.getTime()))) : 0;
      const seen = this.#reads.get(`${t.id}:${userId}`);
      const unread = (this.#messages.get(t.id) ?? []).filter((m) => authorKinds.includes(m.authorKind) && m.createdAt.getTime() >= answeredAt && (!seen || m.createdAt.getTime() > seen.getTime()));
      if (unread.length === 0) continue;
      const newest = unread.reduce((a, b) => (b.createdAt.getTime() > a.createdAt.getTime() || (b.createdAt.getTime() === a.createdAt.getTime() && b.id > a.id) ? b : a));
      rows.push({ threadId: t.id, kind: t.kind, unread: unread.length, latestAt: newest.createdAt, latestAuthorName: newest.authorName ?? null });
    }
    return rows.sort((a, b) => b.latestAt.getTime() - a.latestAt.getTime() || (a.threadId < b.threadId ? 1 : -1));
  };

  accountantMessagesOf: SupportRepository['accountantMessagesOf'] = async ({ organizationIds, limit, before }) =>
    [...this.#conversations.values()]
      .filter((t) => t.kind === 'accountant' && organizationIds.includes(t.organizationId))
      .flatMap((t) => (this.#messages.get(t.id) ?? []).filter((m) => m.authorKind === 'accountant').map((m) => ({ message: copyMessage(m), thread: copyConversation(t) })))
      .sort((a, b) => byNewest(a.message, b.message))
      .filter((r) => !before || r.message.createdAt.getTime() < before.createdAt.getTime() || (r.message.createdAt.getTime() === before.createdAt.getTime() && r.message.id < before.id))
      .slice(0, limit);

  getConversationMessage: SupportRepository['getConversationMessage'] = async (id) => {
    for (const t of this.#conversations.values()) {
      const m = (this.#messages.get(t.id) ?? []).find((x) => x.id === id);
      if (m) return { message: copyMessage(m), thread: copyConversation(t) };
    }
    return null;
  };

  accountantConversationLog: SupportRepository['accountantConversationLog'] = async ({ accountantUserId, since }) =>
    [...this.#conversations.values()]
      .filter((t) => t.kind === 'accountant' && t.counterpartyUserId === accountantUserId && t.lastMessageAt.getTime() >= since.getTime())
      .flatMap((t) => {
        const list = this.#messages.get(t.id) ?? [];
        const earlier = list.filter((m) => m.createdAt.getTime() < since.getTime()).at(-1);
        return [...(earlier ? [earlier] : []), ...list.filter((m) => m.createdAt.getTime() >= since.getTime())].map((m) => ({ threadId: t.id, organizationId: t.organizationId, authorKind: m.authorKind, sendId: m.sendId, createdAt: m.createdAt }));
      })
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime());

  /** MUT-1711: a profile's conversations go with it (ON DELETE CASCADE in Postgres). */
  startThreadFile: SupportRepository['startThreadFile'] = async ({ at, copied, ...input }) => {
    const row: SupportMessageFileRecord = copied
      ? { ...input, messageId: null, status: 'READY', scanStatus: 'CLEAN', objectGeneration: copied.generation, scanAttempts: 0, scanLeaseUntil: null, scanQueuedAt: null, scannedAt: copied.scannedAt ?? at, scanEngine: copied.scanEngine, createdAt: at, completedAt: at }
      : { ...input, messageId: null, status: 'PENDING_UPLOAD', scanStatus: 'PENDING', objectGeneration: null, scanAttempts: 0, scanLeaseUntil: null, scanQueuedAt: null, scannedAt: null, scanEngine: null, createdAt: at, completedAt: null };
    this.#files.set(row.id, row);
    return { ...row };
  };

  getThreadFile: SupportRepository['getThreadFile'] = async (id) => {
    const row = this.#files.get(id);
    return row ? { ...row } : null;
  };

  completeThreadFile: SupportRepository['completeThreadFile'] = async ({ threadId, id, generation, at }) => {
    const row = this.#files.get(id);
    if (!row || row.threadId !== threadId) return null;
    if (row.status === 'PENDING_UPLOAD') Object.assign(row, { status: 'READY', objectGeneration: generation, scanQueuedAt: at, completedAt: at });
    return { ...row };
  };

  threadFilesOf: SupportRepository['threadFilesOf'] = async (threadId) =>
    new Map([...this.#files.values()].filter((f) => f.threadId === threadId && f.messageId !== null).map((f) => [f.messageId!, { ...f }] as const));

  unsentThreadFilesBefore: SupportRepository['unsentThreadFilesBefore'] = async (before, limit) =>
    [...this.#files.values()]
      .filter((f) => f.messageId === null && f.createdAt.getTime() < before.getTime())
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || (a.id < b.id ? -1 : 1))
      .slice(0, limit)
      .map((f) => ({ ...f }));

  deleteUnsentThreadFile: SupportRepository['deleteUnsentThreadFile'] = async (id) => {
    const row = this.#files.get(id);
    if (!row || row.messageId !== null) return false;
    return this.#files.delete(id);
  };

  /** MUT-1714: the scan sweep reads and writes these rows in place (memory.ts `scans`). */
  threadFileRows(): SupportMessageFileRecord[] {
    return [...this.#files.values()];
  }

  threadFileRow(id: string): SupportMessageFileRecord | undefined {
    return this.#files.get(id);
  }

  forgetProfile(organizationId: string): void {
    for (const t of [...this.#conversations.values()]) {
      if (t.organizationId !== organizationId) continue;
      this.#conversations.delete(t.id);
      for (const f of [...this.#files.values()]) if (f.threadId === t.id) this.#files.delete(f.id);
      this.#messages.delete(t.id);
      for (const key of [...this.#reads.keys()]) if (key.startsWith(`${t.id}:`)) this.#reads.delete(key);
    }
  }
}
