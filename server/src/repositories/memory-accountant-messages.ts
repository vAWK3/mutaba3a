import { usageEvent } from '../usage/event.js';
import type { MemoryUsage } from './memory-usage.js';
import type {
  AccountantMessageChannel,
  AccountantMessageDeliveryReason,
  AccountantMessageDeliveryRecord,
  AccountantMessageDeliveryStatus,
  AccountantMessageLocale,
  AccountantMessageMuteRecord,
  AccountantMessageMuteSource,
  AccountantMessageRepository,
  AccountantMessageSendRecord,
  ClaimedAccountantMessageDelivery,
  ReceivedAccountantMessage,
} from './ports.js';
import { ForeignKeyViolation } from './memory.js';

interface SendRow extends AccountantMessageSendRecord {
  idempotencyKeyDigest: string;
}

interface MessageRow {
  id: string;
  sendId: string | null;
  organizationId: string;
  recipientUserId: string;
  accountantUserId: string | null;
  accountantName: string;
  locale: AccountantMessageLocale;
  body: string;
  missingVars: string[];
  readAt: Date | null;
  createdAt: Date;
}

interface DeliveryRow {
  messageId: string;
  channel: AccountantMessageChannel;
  status: AccountantMessageDeliveryStatus;
  reason: AccountantMessageDeliveryReason | null;
  notBefore: Date | null;
  leaseUntil: Date | null;
  attempts: number;
  providerRef: string | null;
  updatedAt: Date;
}

const LIVE: ReadonlySet<string> = new Set(['SCHEDULED', 'SENDING', 'SENT']);
const copySend = (s: SendRow): AccountantMessageSendRecord => {
  const { idempotencyKeyDigest: _digest, ...rest } = s;
  void _digest;
  return { ...rest, bodies: { ...s.bodies }, filter: structuredClone(s.filter), recipientProfileIds: [...s.recipientProfileIds] };
};
const within = (at: Date, from: Date, to: Date) => at.getTime() >= from.getTime() && at.getTime() < to.getTime();

/**
 * MUT-981 (epic MUT-977): accountant messages in memory, one definition with the Postgres one (the shared contract
 * tests). Every method runs with no await between its reads and its writes, standing in for the transaction and the
 * accountant's lock; materialize checks the cap before it writes anything (the memory store has no rollback).
 */
export class MemoryAccountantMessages implements AccountantMessageRepository {
  readonly #sends = new Map<string, SendRow>();
  readonly #messages = new Map<string, MessageRow>();
  readonly #deliveries = new Map<string, DeliveryRow>();
  readonly #mutes = new Map<string, AccountantMessageMuteRecord & { recipientUserId: string }>();

  constructor(
    private readonly deps: { usage: MemoryUsage; personExists: (userId: string) => boolean; organizationExists: (organizationId: string) => boolean },
  ) {}

  #deliveriesOf(messageId: string): DeliveryRow[] {
    return (['APP', 'PUSH', 'EMAIL', 'WHATSAPP'] as const).map((c) => this.#deliveries.get(`${messageId}:${c}`)).filter((d): d is DeliveryRow => !!d);
  }

  #liveSendsOf(accountantUserId: string): SendRow[] {
    return [...this.#sends.values()].filter((s) => s.accountantUserId === accountantUserId && LIVE.has(s.status));
  }

  #cadence(accountantUserId: string, organizationIds: readonly string[], w: { dayFrom: Date; dayTo: Date; weekFrom: Date; weekTo: Date }) {
    const out = new Map<string, { day: number; week: number }>();
    const sends = this.#liveSendsOf(accountantUserId);
    for (const id of organizationIds) {
      const mine = sends.filter((s) => s.recipientProfileIds.includes(id));
      const day = mine.filter((s) => within(s.scheduledFor, w.dayFrom, w.dayTo)).length;
      const week = mine.filter((s) => within(s.scheduledFor, w.weekFrom, w.weekTo)).length;
      if (day > 0 || week > 0) out.set(id, { day, week });
    }
    return out;
  }

  #pending(accountantUserId: string, w: { monthFrom: Date; monthTo: Date; dayFrom: Date; dayTo: Date }) {
    const mine = [...this.#sends.values()].filter((s) => s.accountantUserId === accountantUserId);
    return {
      scheduledThisMonth: mine.filter((s) => s.status === 'SCHEDULED' && within(s.scheduledFor, w.monthFrom, w.monthTo)).reduce((n, s) => n + s.recipientCount, 0),
      sendsToday: mine.filter((s) => within(s.createdAt, w.dayFrom, w.dayTo)).length,
    };
  }

  createSend: AccountantMessageRepository['createSend'] = async (input, limits) => {
    const existing = [...this.#sends.values()].find((s) => s.idempotencyKeyDigest === input.idempotencyKeyDigest);
    if (existing) return { kind: 'duplicate', send: copySend(existing) };
    if (!this.deps.personExists(input.accountantUserId)) throw new ForeignKeyViolation('accountant_message_sends.accountantUserId');
    const { scheduledThisMonth, sendsToday } = this.#pending(input.accountantUserId, limits);
    if (sendsToday >= limits.dailySends) return { kind: 'daily_cap', sendsToday };
    const cadence = this.#cadence(input.accountantUserId, input.recipientProfileIds, limits.cadence);
    const full = input.recipientProfileIds.filter((id) => {
      const c = cadence.get(id);
      return !!c && (c.day >= limits.cadence.perDay || c.week >= limits.cadence.perWeek);
    });
    if (full.length > 0) return { kind: 'cadence', profileIds: full };
    const used = this.deps.usage.countNow(limits.subjectKey, limits.month, 'ACCT_MESSAGES');
    const n = input.recipientProfileIds.length;
    if (limits.cap !== null && used + scheduledThisMonth + n > limits.cap) return { kind: 'over_cap', used, scheduled: scheduledThisMonth, cap: limits.cap };
    const row: SendRow = {
      id: input.id,
      accountantUserId: input.accountantUserId,
      templateId: input.templateId,
      templateVersion: input.templateVersion,
      bodies: { ...input.bodies },
      filter: structuredClone(input.filter),
      status: 'SCHEDULED',
      failedReason: null,
      scheduledFor: input.scheduledFor,
      whatsapp: input.whatsapp,
      recipientProfileIds: [...input.recipientProfileIds],
      recipientCount: n,
      claimedAt: null,
      materializedAt: null,
      createdAt: input.at,
      sentAt: null,
      cancelledAt: null,
      idempotencyKeyDigest: input.idempotencyKeyDigest,
    };
    this.#sends.set(row.id, row);
    return { kind: 'created', send: copySend(row) };
  };

  getSend: AccountantMessageRepository['getSend'] = async (accountantUserId, id) => {
    const s = this.#sends.get(id);
    return s && s.accountantUserId === accountantUserId ? copySend(s) : null;
  };

  listSends: AccountantMessageRepository['listSends'] = async ({ accountantUserId, state, limit, after }) => {
    const mine = [...this.#sends.values()].filter((s) => s.accountantUserId === accountantUserId && (state === 'scheduled' ? s.status === 'SCHEDULED' : s.status !== 'SCHEDULED'));
    const sorted =
      state === 'scheduled'
        ? mine.sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime() || a.id.localeCompare(b.id))
        : mine.sort((a, b) => b.scheduledFor.getTime() - a.scheduledFor.getTime() || b.id.localeCompare(a.id));
    const start = after ? sorted.findIndex((s) => s.id === after) + 1 : 0;
    const page = start > 0 || !after ? sorted.slice(start, start + limit) : [];
    const more = start + limit < sorted.length;
    return { items: page.map(copySend), nextAfter: more && page.length > 0 ? page.at(-1)!.id : null };
  };

  rowsOf: AccountantMessageRepository['rowsOf'] = async (sendId) =>
    [...this.#messages.values()]
      .filter((m) => m.sendId === sendId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.id.localeCompare(b.id))
      .map((m) => ({
        messageId: m.id,
        organizationId: m.organizationId,
        recipientUserId: m.recipientUserId,
        locale: m.locale,
        missingVars: [...m.missingVars],
        readAt: m.readAt,
        deliveries: this.#deliveriesOf(m.id).map((d): AccountantMessageDeliveryRecord => ({ channel: d.channel, status: d.status, reason: d.reason, notBefore: d.notBefore, attempts: d.attempts, updatedAt: d.updatedAt })),
      }));

  cancel: AccountantMessageRepository['cancel'] = async ({ accountantUserId, id, at }) => {
    const s = this.#sends.get(id);
    if (!s || s.accountantUserId !== accountantUserId) return 'not_found';
    if (s.status !== 'SCHEDULED') return 'not_scheduled';
    s.status = 'CANCELLED';
    s.cancelledAt = at;
    return 'cancelled';
  };

  cadenceOf: AccountantMessageRepository['cadenceOf'] = async (accountantUserId, organizationIds, window) => this.#cadence(accountantUserId, organizationIds, window);

  pendingOf: AccountantMessageRepository['pendingOf'] = async (accountantUserId, window) => this.#pending(accountantUserId, window);

  claimDue: AccountantMessageRepository['claimDue'] = async ({ now, staleBefore, limit }) => {
    const due = [...this.#sends.values()]
      .filter((s) => (s.status === 'SCHEDULED' && s.scheduledFor.getTime() <= now.getTime()) || (s.status === 'SENDING' && s.materializedAt === null && s.claimedAt !== null && s.claimedAt.getTime() < staleBefore.getTime()))
      .sort((a, b) => a.scheduledFor.getTime() - b.scheduledFor.getTime() || a.id.localeCompare(b.id))
      .slice(0, limit);
    for (const s of due) {
      s.status = 'SENDING';
      s.claimedAt = now;
    }
    return due.map(copySend);
  };

  createTest: AccountantMessageRepository['createTest'] = async ({ accountantUserId, message: m, dailyTests, dayFrom, dayTo, at }) => {
    if (!this.deps.organizationExists(m.organizationId)) throw new ForeignKeyViolation('accountant_messages.organizationId');
    if (!this.deps.personExists(m.recipientUserId)) throw new ForeignKeyViolation('accountant_messages.recipientUserId');
    const testsToday = [...this.#messages.values()].filter((x) => x.sendId === null && x.accountantUserId === accountantUserId && x.recipientUserId === accountantUserId && within(x.createdAt, dayFrom, dayTo)).length;
    if (testsToday >= dailyTests) return { kind: 'daily_cap', testsToday };
    this.#messages.set(m.id, { id: m.id, sendId: null, organizationId: m.organizationId, recipientUserId: m.recipientUserId, accountantUserId, accountantName: m.accountantName, locale: m.locale, body: m.body, missingVars: [...m.missingVars], readAt: null, createdAt: at });
    for (const d of m.deliveries) this.#deliveries.set(`${m.id}:${d.channel}`, { messageId: m.id, channel: d.channel, status: d.status, reason: d.reason, notBefore: d.notBefore, leaseUntil: null, attempts: 0, providerRef: null, updatedAt: at });
    return { kind: 'created' };
  };

  materialize: AccountantMessageRepository['materialize'] = async ({ sendId, messages, usage, at }) => {
    const send = this.#sends.get(sendId);
    if (!send || send.status !== 'SENDING') return { kind: 'not_sending' };
    if (send.materializedAt !== null) return { kind: 'already' };
    for (const m of messages) {
      if (!this.deps.organizationExists(m.organizationId)) throw new ForeignKeyViolation('accountant_messages.organizationId');
      if (!this.deps.personExists(m.recipientUserId)) throw new ForeignKeyViolation('accountant_messages.recipientUserId');
    }
    const events = usage.organizationIds.map((organizationId) => usageEvent(usage.stamp, { kind: 'ACCOUNTANT_MESSAGE', detail: null, entityKey: `${sendId}:${organizationId}`, organizationId }, at));
    const counted = this.deps.usage.recordManyNow(events, usage.cap);
    if (counted.kind === 'cap_reached') {
      send.status = 'FAILED';
      send.failedReason = 'CAPPED';
      return { kind: 'capped', used: counted.used, cap: counted.cap };
    }
    let pending = 0;
    for (const m of messages) {
      const taken = [...this.#messages.values()].some((o) => o.sendId === sendId && o.organizationId === m.organizationId && o.recipientUserId === m.recipientUserId);
      if (taken) continue;
      this.#messages.set(m.id, { id: m.id, sendId, organizationId: m.organizationId, recipientUserId: m.recipientUserId, accountantUserId: send.accountantUserId, accountantName: m.accountantName, locale: m.locale, body: m.body, missingVars: [...m.missingVars], readAt: null, createdAt: at });
      for (const d of m.deliveries) {
        if (d.status === 'PENDING') pending += 1;
        this.#deliveries.set(`${m.id}:${d.channel}`, { messageId: m.id, channel: d.channel, status: d.status, reason: d.reason, notBefore: d.notBefore, leaseUntil: null, attempts: 0, providerRef: null, updatedAt: at });
      }
    }
    send.materializedAt = at;
    if (pending === 0) {
      send.status = 'SENT';
      send.sentAt = at;
    }
    return { kind: 'materialized', messages: messages.length, pending };
  };

  claimDeliveries: AccountantMessageRepository['claimDeliveries'] = async ({ now, leaseUntil, limit }) => {
    const due = [...this.#deliveries.values()]
      .filter((d) => d.status === 'PENDING' && d.channel !== 'APP' && (d.notBefore === null || d.notBefore.getTime() <= now.getTime()) && (d.leaseUntil === null || d.leaseUntil.getTime() < now.getTime()))
      .sort((a, b) => (a.notBefore?.getTime() ?? 0) - (b.notBefore?.getTime() ?? 0) || a.messageId.localeCompare(b.messageId) || a.channel.localeCompare(b.channel))
      .slice(0, limit);
    return due.map((d): ClaimedAccountantMessageDelivery => {
      d.leaseUntil = leaseUntil;
      d.attempts += 1;
      const m = this.#messages.get(d.messageId)!;
      return {
        messageId: d.messageId,
        channel: d.channel as ClaimedAccountantMessageDelivery['channel'],
        attempts: d.attempts,
        leaseUntil,
        sendId: m.sendId,
        organizationId: m.organizationId,
        recipientUserId: m.recipientUserId,
        accountantUserId: m.accountantUserId,
        accountantName: m.accountantName,
        locale: m.locale,
        body: m.body,
      };
    });
  };

  finishDelivery: AccountantMessageRepository['finishDelivery'] = async ({ messageId, channel, leaseUntil, status, reason, providerRef, at }) => {
    const d = this.#deliveries.get(`${messageId}:${channel}`);
    if (!d || d.status !== 'PENDING' || d.leaseUntil?.getTime() !== leaseUntil.getTime()) return false;
    d.status = status;
    d.reason = reason;
    d.providerRef = providerRef;
    d.leaseUntil = null;
    d.updatedAt = at;
    const sendId = this.#messages.get(messageId)?.sendId ?? null;
    if (sendId) this.#closeIfDone(sendId, at);
    return true;
  };

  #closeIfDone(sendId: string, at: Date): void {
    const send = this.#sends.get(sendId);
    if (!send || send.status !== 'SENDING' || send.materializedAt === null) return;
    const open = [...this.#messages.values()].filter((m) => m.sendId === sendId).some((m) => this.#deliveriesOf(m.id).some((d) => d.status === 'PENDING'));
    if (open) return;
    send.status = 'SENT';
    send.sentAt = at;
  }

  retry: AccountantMessageRepository['retry'] = async ({ accountantUserId, sendId, messageId, notBefore, at }) => {
    const send = this.#sends.get(sendId);
    const m = this.#messages.get(messageId);
    if (!send || send.accountantUserId !== accountantUserId || !m || m.sendId !== sendId) return 'not_found';
    const failed = this.#deliveriesOf(messageId).filter((d) => d.status === 'FAILED' && d.reason !== 'SUPPRESSED');
    if (failed.length === 0) return 'nothing_to_retry';
    for (const d of failed) {
      d.status = 'PENDING';
      d.reason = notBefore ? 'QUIET_HOURS_DEFERRED' : null;
      d.notBefore = notBefore;
      d.leaseUntil = null;
      d.attempts = 0;
      d.updatedAt = at;
    }
    if (send.status === 'SENT') {
      send.status = 'SENDING';
      send.claimedAt = at;
    }
    return 'retried';
  };

  #received(m: MessageRow): ReceivedAccountantMessage {
    return { id: m.id, accountantUserId: m.accountantUserId, accountantName: m.accountantName, organizationId: m.organizationId, body: m.body, createdAt: m.createdAt, readAt: m.readAt };
  }

  listReceived: AccountantMessageRepository['listReceived'] = async ({ recipientUserId, limit, before }) =>
    [...this.#messages.values()]
      .filter((m) => m.recipientUserId === recipientUserId)
      .filter((m) => !before || m.createdAt.getTime() < before.createdAt.getTime() || (m.createdAt.getTime() === before.createdAt.getTime() && m.id < before.id))
      .sort((a, b) => b.createdAt.getTime() - a.createdAt.getTime() || b.id.localeCompare(a.id))
      .slice(0, limit)
      .map((m) => this.#received(m));

  getReceived: AccountantMessageRepository['getReceived'] = async (recipientUserId, id) => {
    const m = this.#messages.get(id);
    return m && m.recipientUserId === recipientUserId ? this.#received(m) : null;
  };

  markRead: AccountantMessageRepository['markRead'] = async ({ recipientUserId, id, at }) => {
    const m = this.#messages.get(id);
    if (!m || m.recipientUserId !== recipientUserId) return false;
    m.readAt ??= at;
    return true;
  };

  unreadCount: AccountantMessageRepository['unreadCount'] = async (recipientUserId) => [...this.#messages.values()].filter((m) => m.recipientUserId === recipientUserId && m.readAt === null).length;

  listMutes: AccountantMessageRepository['listMutes'] = async (recipientUserId) =>
    [...this.#mutes.values()]
      .filter((m) => m.recipientUserId === recipientUserId)
      .sort((a, b) => a.createdAt.getTime() - b.createdAt.getTime() || a.accountantUserId.localeCompare(b.accountantUserId))
      .map(({ accountantUserId, source, createdAt }) => ({ accountantUserId, source, createdAt }));

  setMute: AccountantMessageRepository['setMute'] = async ({ recipientUserId, accountantUserId, muted, source, at }) => {
    const key = `${recipientUserId}:${accountantUserId}`;
    if (!muted) {
      this.#mutes.delete(key);
      return;
    }
    if (this.#mutes.has(key)) return;
    if (!this.deps.personExists(recipientUserId) || !this.deps.personExists(accountantUserId)) throw new ForeignKeyViolation('accountant_message_mutes');
    this.#mutes.set(key, { recipientUserId, accountantUserId, source: source as AccountantMessageMuteSource, createdAt: at });
  };

  pendingPushTimes: AccountantMessageRepository['pendingPushTimes'] = async (recipientUserId, { from, to }) =>
    [...this.#deliveries.values()]
      .filter((d) => d.channel === 'PUSH' && d.status === 'PENDING' && d.notBefore !== null && d.notBefore.getTime() <= to.getTime() && this.#messages.get(d.messageId)?.recipientUserId === recipientUserId)
      .map((d) => new Date(Math.max(d.notBefore!.getTime(), from.getTime())))
      .sort((a, b) => a.getTime() - b.getTime());

  mutedAmong: AccountantMessageRepository['mutedAmong'] = async (accountantUserId, recipientUserIds) => new Set(recipientUserIds.filter((id) => this.#mutes.has(`${id}:${accountantUserId}`)));

  prune: AccountantMessageRepository['prune'] = async (before) => {
    let deliveries = 0;
    for (const [key, d] of this.#deliveries) {
      if (d.updatedAt.getTime() < before.getTime() && d.status !== 'PENDING') {
        this.#deliveries.delete(key);
        deliveries += 1;
      }
    }
    let sends = 0;
    for (const [id, s] of this.#sends) {
      if (s.createdAt.getTime() < before.getTime() && s.status !== 'SCHEDULED' && s.status !== 'SENDING') {
        this.#sends.delete(id);
        for (const m of this.#messages.values()) if (m.sendId === id) m.sendId = null;
        sends += 1;
      }
    }
    return { sends, deliveries };
  };

  /** The account purge: the person's sends and mutes go, the messages they received go; messages they wrote keep their reader, without them. */
  forget(userId: string, deletedOrganizations: ReadonlySet<string>): void {
    for (const [id, s] of this.#sends) if (s.accountantUserId === userId) this.#sends.delete(id);
    for (const m of this.#messages.values()) if (m.sendId !== null && !this.#sends.has(m.sendId)) m.sendId = null;
    for (const [id, m] of this.#messages) {
      if (m.recipientUserId === userId || deletedOrganizations.has(m.organizationId)) {
        this.#messages.delete(id);
        for (const c of ['APP', 'PUSH', 'EMAIL', 'WHATSAPP']) this.#deliveries.delete(`${id}:${c}`);
      } else if (m.accountantUserId === userId) {
        m.accountantUserId = null;
      }
    }
    for (const [key, mute] of this.#mutes) if (mute.recipientUserId === userId || mute.accountantUserId === userId) this.#mutes.delete(key);
  }
}
