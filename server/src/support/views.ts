import { dueStateOf } from './clock.js';
import { storedContextPack } from './context-pack.js';
import type { SupportMessageRecord, SupportSavedReplyRecord, SupportStaffName, SupportThreadRecord } from './records.js';
import { staffNameOf, type SupportSettingsRecord } from './settings.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): what each side sees. The person's view never holds a staff note, the context
 * pack, the owner or the priority; the operator's view holds everything the thread has, and the requester's account in
 * brief (plan, created, profile count: no money and no customer names).
 */
export const PREVIEW_LENGTH = 120;

const iso = (d: Date | null) => (d ? d.toISOString() : null);

export function namesById(names: readonly SupportStaffName[], settings: SupportSettingsRecord): Map<string, string> {
  return new Map(names.map((n) => [n.userId, staffNameOf(n, settings.replyName)]));
}

/** Staff authors on a thread's messages, and its owner: the ids whose names a view needs. */
export function staffIdsOf(messages: readonly SupportMessageRecord[], ...more: (string | null)[]): string[] {
  return [...new Set([...messages.filter((m) => m.authorKind === 'staff' && m.authorUserId).map((m) => m.authorUserId!), ...more.filter((id): id is string => id !== null)])];
}

function unreadOf(thread: SupportThreadRecord, lastStaffReplyAt: Date | null): boolean {
  return lastStaffReplyAt !== null && (thread.personSeenAt === null || lastStaffReplyAt.getTime() > thread.personSeenAt.getTime());
}

function personSummary(thread: SupportThreadRecord, lastStaffReplyAt: Date | null) {
  return {
    id: thread.id,
    category: thread.category,
    status: thread.status,
    replyBy: thread.replyBy.toISOString(),
    firstReplyAt: iso(thread.firstReplyAt),
    lastMessageAt: thread.lastMessageAt.toISOString(),
    unread: unreadOf(thread, lastStaffReplyAt),
    createdAt: thread.createdAt.toISOString(),
  };
}

const lastStaffReply = (messages: readonly SupportMessageRecord[]) => messages.filter((m) => m.authorKind === 'staff' && m.kind === 'reply').at(-1)?.createdAt ?? null;

export function personListItem(thread: SupportThreadRecord, messages: readonly SupportMessageRecord[]) {
  const visible = messages.filter((m) => m.kind !== 'note');
  return { ...personSummary(thread, lastStaffReply(visible)), preview: (visible.at(-1)?.body ?? '').slice(0, PREVIEW_LENGTH) };
}

/**
 * Under `replyName: 'team'` (the default) a staff message carries `staffName: null` and `fromTeam: true`, and the client
 * shows its own localised team label («دعم MTB3A», "MTB3A support", «התמיכה של MTB3A»); no staff member's name leaves.
 */
export function personThreadView(thread: SupportThreadRecord, messages: readonly SupportMessageRecord[], staffNames: Map<string, string>, replyName: SupportSettingsRecord['replyName']) {
  const team = replyName === 'team';
  const visible = messages.filter((m) => m.kind !== 'note');
  return {
    ...personSummary(thread, lastStaffReply(visible)),
    messages: visible.map((m) => ({
      id: m.id,
      from: m.authorKind === 'person' ? ('you' as const) : m.authorKind,
      staffName: m.authorKind === 'staff' && m.authorUserId && !team ? (staffNames.get(m.authorUserId) ?? null) : null,
      fromTeam: m.authorKind === 'staff' && team,
      body: m.body,
      createdAt: m.createdAt.toISOString(),
    })),
  };
}

export interface RequesterInfo {
  email: string | null;
  name: string | null;
}

export function operatorSummary(thread: SupportThreadRecord, input: { now: Date; settings: SupportSettingsRecord; staffNames: Map<string, string>; requester: RequesterInfo }) {
  return {
    id: thread.id,
    category: thread.category,
    priority: thread.priority,
    status: thread.status,
    outcome: thread.outcome,
    channel: thread.channel,
    ownerId: thread.ownerId,
    ownerName: thread.ownerId ? (input.staffNames.get(thread.ownerId) ?? null) : null,
    requester: thread.userId
      ? { kind: 'account' as const, userId: thread.userId, email: input.requester.email, name: input.requester.name }
      : { kind: 'email' as const, userId: null, email: thread.requesterEmail, name: null },
    locale: thread.locale,
    replyBy: thread.replyBy.toISOString(),
    dueState: thread.status === 'open' ? dueStateOf({ replyBy: thread.replyBy, priority: thread.priority, now: input.now }, input.settings) : null,
    firstReplyAt: iso(thread.firstReplyAt),
    lastMessageAt: thread.lastMessageAt.toISOString(),
    incidentLink: thread.incidentLink,
    unverifiedSender: thread.unverifiedSender,
    createdAt: thread.createdAt.toISOString(),
  };
}

export function operatorMessages(messages: readonly SupportMessageRecord[], staffNames: Map<string, string>, requesterName: string | null) {
  return messages.map((m) => ({
    id: m.id,
    authorKind: m.authorKind,
    authorName: m.authorKind === 'staff' ? (m.authorUserId ? (staffNames.get(m.authorUserId) ?? null) : null) : m.authorKind === 'person' ? requesterName : null,
    kind: m.kind,
    body: m.body,
    draftUsed: m.draftUsed,
    createdAt: m.createdAt.toISOString(),
  }));
}

export const operatorContext = (thread: SupportThreadRecord) => storedContextPack(thread.context) as Record<string, unknown> | null;

export function savedReplyView(r: SupportSavedReplyRecord) {
  return { id: r.id, title: r.title, body: r.body, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() };
}

export function settingsView(s: SupportSettingsRecord) {
  return { ...s, updatedAt: iso(s.updatedAt) };
}
