import { randomUUID } from 'node:crypto';
import { defaultSupportSettings, type SupportSettingsRecord } from '../support/settings.js';
import type { SupportCallRecord, SupportMessageRecord, SupportRepository, SupportSavedReplyRecord, SupportThreadRecord } from '../support/records.js';
import type { UserRecord } from './ports.js';

const copyThread = (t: SupportThreadRecord): SupportThreadRecord => ({ ...t, context: t.context ? structuredClone(t.context) : null });
const copyMessage = (m: SupportMessageRecord): SupportMessageRecord => ({ ...m });
const copyReply = (r: SupportSavedReplyRecord): SupportSavedReplyRecord => ({ ...r, body: { ...r.body } });
const copySettings = (s: SupportSettingsRecord): SupportSettingsRecord => ({ ...s, workingDays: [...s.workingDays], holidays: [...s.holidays], callAllowance: { ...s.callAllowance } });
const copyCall = (c: SupportCallRecord): SupportCallRecord => ({ ...c, slots: c.slots.map((d) => new Date(d.getTime())) });

const byReplyByThenId = (a: SupportThreadRecord, b: SupportThreadRecord) => a.replyBy.getTime() - b.replyBy.getTime() || a.id.localeCompare(b.id);
const byLatestThenId = (a: SupportThreadRecord, b: SupportThreadRecord) => b.lastMessageAt.getTime() - a.lastMessageAt.getTime() || b.id.localeCompare(a.id);

/** MUT-1240: the support desk in memory, one definition with the Postgres one (prisma-support.ts). */
export class MemorySupport implements SupportRepository {
  readonly #threads = new Map<string, SupportThreadRecord>();
  readonly #messages = new Map<string, SupportMessageRecord[]>();
  readonly #replies = new Map<string, SupportSavedReplyRecord>();
  readonly #views = new Map<string, Date>();
  readonly #supportNames = new Map<string, string | null>();
  readonly #calls = new Map<string, SupportCallRecord>();
  #settings: SupportSettingsRecord | null = null;
  readonly #person: (id: string) => UserRecord | undefined;
  readonly #people: () => Iterable<UserRecord>;

  constructor(person: (id: string) => UserRecord | undefined, people: () => Iterable<UserRecord> = () => []) {
    this.#person = person;
    this.#people = people;
  }

  createThread: SupportRepository['createThread'] = async ({ thread, message }) => {
    const row: SupportThreadRecord = { ...thread, id: randomUUID(), status: 'open', outcome: null, ownerId: null, firstReplyAt: null, personSeenAt: null, nudgedAt: null, lateNudgedAt: null, closedAt: null, replyTokenHash: null, unverifiedSender: thread.unverifiedSender ?? false, updatedAt: thread.createdAt };
    const first: SupportMessageRecord = { ...message, externalId: message.externalId ?? null, id: randomUUID(), threadId: row.id };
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
    const row: SupportMessageRecord = { ...message, externalId: message.externalId ?? null, id: randomUUID(), threadId };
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
}
