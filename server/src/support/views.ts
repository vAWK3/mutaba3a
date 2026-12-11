import { dueStateOf } from './clock.js';
import { storedContextPack } from './context-pack.js';
import type { SupportCallRecord, SupportMessageRecord, SupportSavedReplyRecord, SupportStaffName, SupportThreadRecord } from './records.js';
import { staffNameOf, type SupportSettingsRecord } from './settings.js';

/**
 * MUT-1240 (epic MUT-1238, ADR-470): what each side sees. The person's view never holds a staff note, the context
 * pack, the owner or the priority; the operator's view holds everything the thread has, and the requester's account in
 * brief (plan, created, profile count: no money and no customer names).
 */
export const PREVIEW_LENGTH = 120;

/**
 * MUT-1711 (ADR-508): the desk reads `support` threads only (`deskWhere`), whose messages are written by a person, staff
 * or the system. An `accountant` author belongs to a profile's conversation, and a `card` is reserved (MUT-1426, never
 * written yet); neither is part of the desk's views.
 */
type DeskMessageRecord = SupportMessageRecord & {
  authorKind: Exclude<SupportMessageRecord['authorKind'], 'accountant'>;
  kind: Exclude<SupportMessageRecord['kind'], 'card'>;
};
const isDeskMessage = (m: SupportMessageRecord): m is DeskMessageRecord => m.authorKind !== 'accountant' && m.kind !== 'card';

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
export function personThreadView(
  thread: SupportThreadRecord,
  messages: readonly SupportMessageRecord[],
  staffNames: Map<string, string>,
  replyName: SupportSettingsRecord['replyName'],
  calls: { list: readonly SupportCallRecord[]; accountPhone: string | null } = { list: [], accountPhone: null },
) {
  const team = replyName === 'team';
  const visible = messages.filter(isDeskMessage).filter((m) => m.kind !== 'note');
  // MUT-1245: an on-site quote is staff-only (a note); the person never sees it, its amount or that it exists.
  const shown = calls.list.filter((c) => c.kind !== 'onsite').map((c) => personCallView(c, calls.accountPhone));
  const byMessage = new Map(shown.flatMap((c) => (c.messageId ? [[c.messageId, c] as const] : [])));
  return {
    ...personSummary(thread, lastStaffReply(visible)),
    messages: visible.map((m) => {
      const call = byMessage.get(m.id);
      return {
        id: m.id,
        from: m.authorKind === 'person' ? ('you' as const) : m.authorKind,
        staffName: m.authorKind === 'staff' && m.authorUserId && !team ? (staffNames.get(m.authorUserId) ?? null) : null,
        fromTeam: m.authorKind === 'staff' && team,
        body: m.body,
        createdAt: m.createdAt.toISOString(),
        ...(call ? { call } : {}),
      };
    }),
    calls: shown,
  };
}

/**
 * MUT-1245 (ADR-500): a call as the person sees it: no exception flag, no offering operator, no quote. `phone` is the
 * number they confirmed, or, while the offer is open, their account's own number to start from.
 */
export function personCallView(c: SupportCallRecord, accountPhone: string | null) {
  return {
    id: c.id,
    messageId: c.messageId,
    kind: c.kind as 'online' | 'callback',
    status: c.status,
    link: c.kind === 'online' ? c.link : null,
    slots: c.slots.map((s) => s.toISOString()),
    slotAt: iso(c.slotAt),
    phone: c.kind === 'callback' ? (c.status === 'offered' ? accountPhone : c.phone) : null,
  };
}

/** MUT-1245: a call as operators see it: everything, the phone the person confirmed included. */
export function operatorCallView(c: SupportCallRecord) {
  return {
    id: c.id,
    messageId: c.messageId,
    kind: c.kind,
    status: c.status,
    link: c.link,
    slots: c.slots.map((s) => s.toISOString()),
    slotAt: iso(c.slotAt),
    pickedAt: iso(c.pickedAt),
    phone: c.phone,
    quoteMinor: c.quoteMinor,
    quoteCurrency: c.quoteCurrency,
    outcomeNote: c.outcomeNote,
    exception: c.exception,
    createdAt: c.createdAt.toISOString(),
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

export function operatorMessages(messages: readonly SupportMessageRecord[], staffNames: Map<string, string>, requesterName: string | null, calls: readonly SupportCallRecord[] = []) {
  const byMessage = new Map(calls.flatMap((c) => (c.messageId ? [[c.messageId, c] as const] : [])));
  return messages.filter(isDeskMessage).map((m) => {
    const call = byMessage.get(m.id);
    return {
      id: m.id,
      authorKind: m.authorKind,
      authorName: m.authorKind === 'staff' ? (m.authorUserId ? (staffNames.get(m.authorUserId) ?? null) : null) : m.authorKind === 'person' ? requesterName : null,
      kind: m.kind,
      body: m.body,
      draftUsed: m.draftUsed,
      createdAt: m.createdAt.toISOString(),
      ...(call ? { call: operatorCallView(call) } : {}),
    };
  });
}

export const operatorContext = (thread: SupportThreadRecord) => storedContextPack(thread.context) as Record<string, unknown> | null;

export function savedReplyView(r: SupportSavedReplyRecord) {
  return { id: r.id, title: r.title, body: r.body, createdAt: r.createdAt.toISOString(), updatedAt: r.updatedAt.toISOString() };
}

export function settingsView(s: SupportSettingsRecord) {
  return { ...s, callAllowance: { ...s.callAllowance }, updatedAt: iso(s.updatedAt) };
}
