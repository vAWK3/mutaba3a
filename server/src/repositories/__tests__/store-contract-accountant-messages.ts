import { createHash, randomUUID } from 'node:crypto';
import { describe, expect, it } from 'vitest';
import { usageEvent } from '../../usage/event.js';
import type { AccountantMessageSendLimits, CreateUserInput, LedgerStore, NewAccountantMessageSend, NewAccountantThreadMessage, NewThreadDelivery, UsageStamp } from '../ports.js';

/**
 * MUT-1715: what each store gives the contract about the old per-owner table (accountant_messages), which nothing writes
 * any more: how many rows these readers have, and a row seeded as a send wrote it before S5a (moved by S1's backfill:
 * its deliveries name the thread message and, in `legacyMessageId`, the row). MUT-1997 removes both with the table.
 */
export interface LegacyRowHooks {
  rowsOf(store: LedgerStore, recipientUserIds: readonly string[]): Promise<number>;
  seed(store: LedgerStore, input: { id: string; sendId: string; organizationId: string; recipientUserId: string; accountantUserId: string; accountantName: string; locale: 'ar' | 'en' | 'he'; body: string; threadMessageId: string; deliveries: readonly Omit<NewThreadDelivery, 'messageId' | 'recipientUserId'>[]; at: Date }): Promise<void>;
}

/**
 * MUT-981 storage contract (epic MUT-977): accountant message sends, the messages clients read, their deliveries and
 * mutes. Run against the memory store and Postgres. The concurrency cases (two sends at the cap, two dispatchers) are
 * the ones the plan pins: the monthly cap is checked and consumed in one transaction, and a dispatcher never takes
 * what another holds. MUT-1715 (S5a): a send writes thread messages only (one per client book), its deliveries keyed on
 * them; a test is a usage event; nothing is written to accountant_messages.
 */
export function describeLedgerStoreAccountantMessagesContract(name: string, makeStore: () => Promise<LedgerStore>, legacy: LegacyRowHooks): void {
  const unique = () => Math.random().toString(36).slice(2, 10);
  const T0 = new Date(Date.UTC(2026, 11, 3, 9, 0, 0));
  const plus = (ms: number) => new Date(T0.getTime() + ms);
  const MIN = 60_000;
  const DAY = 86_400_000;
  const userInput = (displayName: string): CreateUserInput => ({
    email: `p-${unique()}@books.ps`,
    displayName,
    passwordHash: '$argon2id$v=19$m=19456,t=2,p=1$c2FsdA$aGFzaA',
    locale: 'ar',
    personal: { name: 'Personal', slug: `personal-${unique()}`, defaultCurrency: 'ILS', timezone: 'Asia/Jerusalem' },
    at: T0,
  });
  /** A person and their personal profile (standing in for a client book here). */
  const person = async (store: LedgerStore, displayName = 'Samer') => {
    const created = await store.users.create(userInput(displayName));
    return { id: created.user.id, bookId: created.personalOrganization.id };
  };

  const window = {
    dayFrom: new Date(Date.UTC(2026, 11, 2, 22)),
    dayTo: new Date(Date.UTC(2026, 11, 3, 22)),
    weekFrom: new Date(Date.UTC(2026, 10, 28, 22)),
    weekTo: new Date(Date.UTC(2026, 11, 5, 22)),
  };
  /** The cadence windows of the Jerusalem day `k` days after T0's (all inside T0's week, Sunday 29 November to Saturday 5 December). */
  const cadenceOnDay = (k: number) => ({ perDay: 1, perWeek: 3, dayFrom: new Date(window.dayFrom.getTime() + k * DAY), dayTo: new Date(window.dayTo.getTime() + k * DAY), weekFrom: window.weekFrom, weekTo: window.weekTo });
  const limits = (accountantId: string, over: Partial<AccountantMessageSendLimits> = {}): AccountantMessageSendLimits => ({
    subjectKey: `user:${accountantId}`,
    month: '2026-12',
    monthFrom: new Date(Date.UTC(2026, 10, 30, 22)),
    monthTo: new Date(Date.UTC(2026, 11, 31, 22)),
    cap: null,
    dailySends: 20,
    dayFrom: window.dayFrom,
    dayTo: window.dayTo,
    cadence: { perDay: 1, perWeek: 3, ...window },
    ...over,
  });
  const newSend = (accountantId: string, books: string[], over: Partial<NewAccountantMessageSend> = {}): NewAccountantMessageSend => ({
    id: randomUUID(),
    accountantUserId: accountantId,
    templateId: null,
    templateVersion: null,
    bodies: { ar: 'مرحبا {{clientName}}' },
    filter: { kind: 'all' },
    scheduledFor: T0,
    whatsapp: false,
    recipientProfileIds: books,
    idempotencyKeyDigest: createHash('sha256').update(randomUUID()).digest('hex'),
    at: T0,
    ...over,
  });
  const stamp = (accountantId: string): UsageStamp => ({ subjectKey: `user:${accountantId}`, plan: 'solo', door: 'JOB', actorUserId: accountantId });
  type Deliveries = NewAccountantThreadMessage['recipients'][number]['deliveries'];
  const PUSHED: Deliveries = [
    { channel: 'APP', status: 'SENT', reason: null, notBefore: null },
    { channel: 'PUSH', status: 'PENDING', reason: null, notBefore: null },
    { channel: 'EMAIL', status: 'SKIPPED', reason: 'HAS_PUSH', notBefore: null },
  ];
  /** One client book's thread message, to these owners (each with the same channels unless given). */
  const message = (bookId: string, recipientIds: string[], body = 'مرحبا سامر', deliveries: Deliveries = PUSHED): NewAccountantThreadMessage => ({
    organizationId: bookId,
    accountantName: 'Hadi',
    locale: 'ar',
    body,
    recipients: recipientIds.map((recipientUserId) => ({ recipientUserId, deliveries })),
  });

  async function created(store: LedgerStore, accountantId: string, books: string[], over: Partial<NewAccountantMessageSend> = {}, lim: Partial<AccountantMessageSendLimits> = {}) {
    const r = await store.accountantMessages.createSend(newSend(accountantId, books, over), limits(accountantId, lim));
    if (r.kind !== 'created') throw new Error(`send not created: ${r.kind}`);
    return r.send;
  }

  /**
   * On Postgres the database is shared by every test (and test file): the dispatcher's claims also take other tests'
   * due rows, so each test looks only at its own (`own`), and claims with a large limit.
   */
  const ALL = 1000;
  const own = <T extends { id?: string; messageId?: string }>(rows: readonly T[], ids: readonly string[]) => rows.filter((r) => ids.includes((r.messageId ?? r.id)!));

  /**
   * A claimed send, its messages written: one thread message per book, to the owners given. `rows` is the send's view
   * (one per book and owner, `messageId` = the book's thread message).
   */
  async function materialized(store: LedgerStore, accountantId: string, pairs: { bookId: string; id: string }[], cap: number | null = null) {
    const send = await created(store, accountantId, [...new Set(pairs.map((p) => p.bookId))]);
    await store.accountantMessages.claimDue({ now: T0, staleBefore: plus(-10 * MIN), limit: ALL });
    const books = [...new Set(pairs.map((p) => p.bookId))];
    const messages = books.map((bookId) => message(bookId, pairs.filter((p) => p.bookId === bookId).map((p) => p.id)));
    const result = await store.accountantMessages.materialize({ sendId: send.id, messages, usage: { stamp: stamp(accountantId), cap, organizationIds: books }, at: T0 });
    const rows = await store.accountantMessages.rowsOf(send.id);
    /** The thread message one reader's row names. */
    const of = (recipientUserId: string) => rows.find((r) => r.recipientUserId === recipientUserId)!.messageId;
    return { send, rows, of, result };
  }

  describe(`${name}: accountant message sends`, () => {
    it('writes a SCHEDULED send; the same Idempotency-Key answers the same send', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const input = newSend(acc.id, [a.bookId], { scheduledFor: plus(DAY), filter: { kind: 'pick', profileIds: [a.bookId] } });
      const first = await store.accountantMessages.createSend(input, limits(acc.id));
      expect(first).toMatchObject({ kind: 'created', send: { status: 'SCHEDULED', recipientCount: 1, recipientProfileIds: [a.bookId], filter: { kind: 'pick', profileIds: [a.bookId] }, bodies: { ar: 'مرحبا {{clientName}}' } } });
      const again = await store.accountantMessages.createSend({ ...input, id: randomUUID() }, limits(acc.id));
      expect(again.kind).toBe('duplicate');
      expect(again.kind === 'duplicate' && again.send.id).toBe(input.id);
      expect((await store.accountantMessages.getSend(acc.id, input.id))?.id).toBe(input.id);
      const stranger = await person(store);
      expect(await store.accountantMessages.getSend(stranger.id, input.id)).toBeNull();
    });

    it('refuses past the daily send cap', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const books = await Promise.all([person(store), person(store), person(store)]);
      await created(store, acc.id, [books[0]!.bookId], {}, { dailySends: 2 });
      await created(store, acc.id, [books[1]!.bookId], {}, { dailySends: 2 });
      expect(await store.accountantMessages.createSend(newSend(acc.id, [books[2]!.bookId]), limits(acc.id, { dailySends: 2 }))).toEqual({ kind: 'daily_cap', sendsToday: 2 });
    });

    it('cadence: one send a client book a day, three a week; cancelled sends do not count', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const b = await person(store);
      const first = await created(store, acc.id, [a.bookId]);
      expect(await store.accountantMessages.createSend(newSend(acc.id, [a.bookId, b.bookId]), limits(acc.id))).toEqual({ kind: 'cadence', profileIds: [a.bookId] });
      expect((await store.accountantMessages.cadenceOf(acc.id, [a.bookId, b.bookId], window)).get(a.bookId)).toEqual({ day: 1, week: 1 });
      expect(await store.accountantMessages.cancel({ accountantUserId: acc.id, id: first.id, at: T0 })).toBe('cancelled');
      await created(store, acc.id, [a.bookId, b.bookId]);
      // Two more days this week fill it (3), then a fourth day is refused for the week.
      await created(store, acc.id, [a.bookId], { scheduledFor: plus(DAY) }, { cadence: cadenceOnDay(1) });
      await created(store, acc.id, [a.bookId], { scheduledFor: plus(-DAY) }, { cadence: cadenceOnDay(-1) });
      const fourth = await store.accountantMessages.createSend(newSend(acc.id, [a.bookId], { scheduledFor: plus(2 * DAY) }), limits(acc.id, { cadence: cadenceOnDay(2) }));
      expect(fourth).toEqual({ kind: 'cadence', profileIds: [a.bookId] });
    });

    it('the monthly cap counts what was sent and what is scheduled this month', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const books = await Promise.all([person(store), person(store), person(store), person(store)]);
      await materialized(store, acc.id, [books[0]!]);
      await created(store, acc.id, [books[1]!.bookId], { scheduledFor: plus(DAY) });
      // used 1 + scheduled 1 + 2 = 4 > 3
      expect(await store.accountantMessages.createSend(newSend(acc.id, [books[2]!.bookId, books[3]!.bookId]), limits(acc.id, { cap: 3 }))).toEqual({ kind: 'over_cap', used: 1, scheduled: 1, cap: 3 });
      expect((await store.accountantMessages.createSend(newSend(acc.id, [books[2]!.bookId]), limits(acc.id, { cap: 3 }))).kind).toBe('created');
      expect(await store.accountantMessages.pendingOf(acc.id, { monthFrom: limits(acc.id).monthFrom, monthTo: limits(acc.id).monthTo, dayFrom: window.dayFrom, dayTo: window.dayTo })).toEqual({ scheduledThisMonth: 2, sendsToday: 3 });
    });

    it('two sends at once at cap - 1: only one passes', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const b = await person(store);
      const results = await Promise.all([
        store.accountantMessages.createSend(newSend(acc.id, [a.bookId]), limits(acc.id, { cap: 1 })),
        store.accountantMessages.createSend(newSend(acc.id, [b.bookId]), limits(acc.id, { cap: 1 })),
      ]);
      expect(results.map((r) => r.kind).sort()).toEqual(['created', 'over_cap']);
    });

    it('cancel: only a SCHEDULED send of one\'s own; a cancelled send is never claimed', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const send = await created(store, acc.id, [a.bookId], { scheduledFor: plus(MIN) });
      expect(await store.accountantMessages.cancel({ accountantUserId: a.id, id: send.id, at: T0 })).toBe('not_found');
      expect(await store.accountantMessages.cancel({ accountantUserId: acc.id, id: send.id, at: T0 })).toBe('cancelled');
      expect(await store.accountantMessages.cancel({ accountantUserId: acc.id, id: send.id, at: T0 })).toBe('not_scheduled');
      expect(own(await store.accountantMessages.claimDue({ now: plus(DAY), staleBefore: T0, limit: ALL }), [send.id])).toEqual([]);
      expect((await store.accountantMessages.getSend(acc.id, send.id))).toMatchObject({ status: 'CANCELLED', cancelledAt: T0 });
    });

    it('lists scheduled soonest first and sent newest first, a page at a time', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const books = await Promise.all([person(store), person(store), person(store)]);
      const later = await created(store, acc.id, [books[0]!.bookId], { scheduledFor: plus(2 * DAY) });
      const soon = await created(store, acc.id, [books[1]!.bookId], { scheduledFor: plus(DAY) });
      const { send: done } = await materialized(store, acc.id, [books[2]!]);
      const p1 = await store.accountantMessages.listSends({ accountantUserId: acc.id, state: 'scheduled', limit: 1, after: null });
      expect(p1.items.map((s) => s.id)).toEqual([soon.id]);
      const p2 = await store.accountantMessages.listSends({ accountantUserId: acc.id, state: 'scheduled', limit: 1, after: p1.nextAfter });
      expect(p2).toEqual({ items: [expect.objectContaining({ id: later.id })], nextAfter: null });
      expect((await store.accountantMessages.listSends({ accountantUserId: acc.id, state: 'sent', limit: 10, after: null })).items.map((s) => s.id)).toEqual([done.id]);
    });
  });

  describe(`${name}: the dispatcher's claims`, () => {
    it('claims what is due once; a SENDING send left over 10 minutes is taken again', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const b = await person(store);
      const due = await created(store, acc.id, [a.bookId]);
      await created(store, acc.id, [b.bookId], { scheduledFor: plus(DAY) });
      const later = (await store.accountantMessages.listSends({ accountantUserId: acc.id, state: 'scheduled', limit: 10, after: null })).items.map((x) => x.id);
      const mine = [due.id, ...later];
      const [one, two] = await Promise.all([
        store.accountantMessages.claimDue({ now: T0, staleBefore: plus(-10 * MIN), limit: ALL }),
        store.accountantMessages.claimDue({ now: T0, staleBefore: plus(-10 * MIN), limit: ALL }),
      ]);
      expect(own([...one!, ...two!], mine).map((s) => s.id)).toEqual([due.id]);
      expect(own(await store.accountantMessages.claimDue({ now: plus(MIN), staleBefore: plus(-9 * MIN), limit: ALL }), mine)).toEqual([]);
      const again = own(await store.accountantMessages.claimDue({ now: plus(11 * MIN), staleBefore: plus(MIN), limit: ALL }), mine);
      expect(again.map((s) => [s.id, s.status])).toEqual([[due.id, 'SENDING']]);
    });

    it('MUT-1715: materializes once into the threads: one thread message per client book, deliveries keyed on it, nothing in accountant_messages', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const coOwner = await person(store);
      const b = await person(store);
      const { send, rows, of, result } = await materialized(store, acc.id, [a, { bookId: a.bookId, id: coOwner.id }, b]);
      expect(result).toEqual({ kind: 'materialized', messages: 2, pending: 3 });
      // Usage once per client book, not per owner.
      expect((await store.usage.countersFor(`user:${acc.id}`, ['2026-12'])).find((c) => c.meter === 'ACCT_MESSAGES')?.count).toBe(2);
      // Co-owners share their book's thread message; each has their own deliveries and row.
      expect(rows.map((r) => r.recipientUserId).sort()).toEqual([a.id, coOwner.id, b.id].sort());
      expect(of(a.id)).toBe(of(coOwner.id));
      expect(of(a.id)).not.toBe(of(b.id));
      for (const r of rows) expect(r).toMatchObject({ missingVars: [], readAt: null, deliveries: [{ channel: 'APP', status: 'SENT' }, { channel: 'PUSH', status: 'PENDING' }, { channel: 'EMAIL', status: 'SKIPPED', reason: 'HAS_PUSH' }] });
      // The thread message: the accountant's, in the pair thread of the book, carrying the send.
      const written = await store.support.getConversationMessage(of(a.id));
      expect(written).toMatchObject({ message: { authorKind: 'accountant', authorUserId: acc.id, authorName: 'Hadi', body: 'مرحبا سامر', sendId: send.id, kind: 'message', createdAt: T0 }, thread: { kind: 'accountant', organizationId: a.bookId, counterpartyUserId: acc.id } });
      // The push names the thread message (no legacy row).
      const claimed = own(await store.accountantMessages.claimDeliveries({ now: T0, leaseUntil: plus(5 * MIN), limit: ALL }), [of(a.id), of(b.id)]);
      expect(claimed).toHaveLength(3);
      for (const d of claimed) expect(d.contentId).toBe(d.messageId);
      expect(claimed.filter((d) => d.organizationId === a.bookId).map((d) => d.threadId)).toEqual([written!.thread.id, written!.thread.id]);
      // A second run writes nothing.
      expect(await store.accountantMessages.materialize({ sendId: send.id, messages: [message(a.bookId, [a.id])], usage: { stamp: stamp(acc.id), cap: null, organizationIds: [a.bookId] }, at: T0 })).toEqual({ kind: 'already' });
      const inThread = (await store.support.accountantMessagesOf({ organizationIds: [a.bookId], limit: 50, before: null })).filter((r) => r.message.sendId === send.id);
      expect(inThread).toHaveLength(1);
      expect((await store.usage.countersFor(`user:${acc.id}`, ['2026-12'])).find((c) => c.meter === 'ACCT_MESSAGES')?.count).toBe(2);
      expect(await legacy.rowsOf(store, [a.id, coOwner.id, b.id, acc.id])).toBe(0);
    });

    it('MUT-1715: a second send to the same book writes into the same pair thread', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const first = await materialized(store, acc.id, [a]);
      const second = await created(store, acc.id, [a.bookId], { scheduledFor: plus(MIN) }, { cadence: { perDay: 9, perWeek: 9, ...window } });
      await store.accountantMessages.claimDue({ now: plus(MIN), staleBefore: plus(-10 * MIN), limit: ALL });
      await store.accountantMessages.materialize({ sendId: second.id, messages: [message(a.bookId, [a.id], 'ثانية')], usage: { stamp: stamp(acc.id), cap: null, organizationIds: [a.bookId] }, at: plus(MIN) });
      const [row] = await store.accountantMessages.rowsOf(second.id);
      const [one, two] = await Promise.all([store.support.getConversationMessage(first.of(a.id)), store.support.getConversationMessage(row!.messageId)]);
      expect(two!.thread.id).toBe(one!.thread.id);
      expect(two!.message.body).toBe('ثانية');
    });

    it('over the cap at dispatch: nothing is written and the send FAILS (CAPPED); two sends racing at cap - 1 never overshoot', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const books = await Promise.all([person(store), person(store), person(store)]);
      await materialized(store, acc.id, [books[0]!], 2);
      const s1 = await created(store, acc.id, [books[1]!.bookId]);
      const s2 = await created(store, acc.id, [books[2]!.bookId], { scheduledFor: plus(1000) });
      await store.accountantMessages.claimDue({ now: plus(1000), staleBefore: plus(-10 * MIN), limit: ALL });
      const results = await Promise.all([s1, s2].map((s, i) =>
        store.accountantMessages.materialize({ sendId: s.id, messages: [message(books[i + 1]!.bookId, [books[i + 1]!.id])], usage: { stamp: stamp(acc.id), cap: 2, organizationIds: [books[i + 1]!.bookId] }, at: plus(1000) }),
      ));
      expect(results.map((r) => r.kind).sort()).toEqual(['capped', 'materialized']);
      const failed = results[0]!.kind === 'capped' ? s1 : s2;
      const failedBook = failed === s1 ? books[1]! : books[2]!;
      expect(await store.accountantMessages.getSend(acc.id, failed.id)).toMatchObject({ status: 'FAILED', failedReason: 'CAPPED' });
      expect(await store.accountantMessages.rowsOf(failed.id)).toEqual([]);
      // A capped send fails as a whole: no thread message, no thread.
      expect(await store.support.accountantMessagesOf({ organizationIds: [failedBook.bookId], limit: 10, before: null })).toEqual([]);
      expect((await store.usage.countersFor(`user:${acc.id}`, ['2026-12'])).find((c) => c.meter === 'ACCT_MESSAGES')?.count).toBe(2);
    });

    it('MUT-1405: a send already written (only held rows left) is not taken again by the stale rule', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const { send } = await materialized(store, acc.id, [a]);
      expect(own(await store.accountantMessages.claimDue({ now: plus(11 * MIN), staleBefore: plus(MIN), limit: ALL }), [send.id])).toEqual([]);
    });

    it('two dispatchers never hold the same delivery; a finished send is SENT', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const people = await Promise.all([person(store), person(store), person(store)]);
      const { send, of } = await materialized(store, acc.id, people);
      const lease = plus(5 * MIN);
      const ids = people.map((p) => of(p.id));
      const [x, y] = await Promise.all([
        store.accountantMessages.claimDeliveries({ now: T0, leaseUntil: lease, limit: ALL }),
        store.accountantMessages.claimDeliveries({ now: T0, leaseUntil: lease, limit: ALL }),
      ]);
      const everything = [...x!, ...y!].map((d) => `${d.messageId}:${d.recipientUserId}:${d.channel}`);
      expect(new Set(everything).size).toBe(everything.length);
      const held = own([...x!, ...y!], ids);
      expect(held).toHaveLength(3);
      expect(own(await store.accountantMessages.claimDeliveries({ now: plus(MIN), leaseUntil: plus(6 * MIN), limit: ALL }), ids)).toEqual([]);
      for (const d of held) expect(d).toMatchObject({ channel: 'PUSH', attempts: 1, sendId: send.id, accountantName: 'Hadi', body: 'مرحبا سامر', locale: 'ar', fromClient: false });
      for (const p of people.slice(0, 2)) expect(await store.accountantMessages.finishDelivery({ messageId: of(p.id), recipientUserId: p.id, channel: 'PUSH', leaseUntil: lease, status: 'SENT', reason: null, providerRef: null, at: plus(MIN) })).toBe(true);
      expect((await store.accountantMessages.getSend(acc.id, send.id))?.status).toBe('SENDING');
      // A stale hold can't finish what a later hold took.
      expect(await store.accountantMessages.finishDelivery({ messageId: of(people[2]!.id), recipientUserId: people[2]!.id, channel: 'PUSH', leaseUntil: plus(1), status: 'SENT', reason: null, providerRef: null, at: plus(MIN) })).toBe(false);
      expect(await store.accountantMessages.finishDelivery({ messageId: of(people[2]!.id), recipientUserId: people[2]!.id, channel: 'PUSH', leaseUntil: lease, status: 'FAILED', reason: 'PROVIDER_ERROR', providerRef: null, at: plus(MIN) })).toBe(true);
      expect(await store.accountantMessages.getSend(acc.id, send.id)).toMatchObject({ status: 'SENT', sentAt: plus(MIN) });
    });

    it('a delivery waits for its notBefore; an expired hold is taken again with one more attempt', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const send = await created(store, acc.id, [a.bookId]);
      await store.accountantMessages.claimDue({ now: T0, staleBefore: plus(-10 * MIN), limit: ALL });
      const morning = plus(10 * 3_600_000);
      const m = message(a.bookId, [a.id], 'x', [
        { channel: 'APP', status: 'SENT', reason: null, notBefore: null },
        { channel: 'EMAIL', status: 'PENDING', reason: 'QUIET_HOURS_DEFERRED', notBefore: morning },
      ]);
      await store.accountantMessages.materialize({ sendId: send.id, messages: [m], usage: { stamp: stamp(acc.id), cap: null, organizationIds: [a.bookId] }, at: T0 });
      const [row] = await store.accountantMessages.rowsOf(send.id);
      const id = row!.messageId;
      expect(own(await store.accountantMessages.claimDeliveries({ now: plus(MIN), leaseUntil: plus(6 * MIN), limit: ALL }), [id])).toEqual([]);
      const first = own(await store.accountantMessages.claimDeliveries({ now: morning, leaseUntil: plus(10 * 3_600_000 + 5 * MIN), limit: ALL }), [id]);
      expect(first.map((d) => [d.channel, d.attempts])).toEqual([['EMAIL', 1]]);
      const second = own(await store.accountantMessages.claimDeliveries({ now: plus(10 * 3_600_000 + 6 * MIN), leaseUntil: plus(11 * 3_600_000), limit: ALL }), [id]);
      expect(second.map((d) => [d.channel, d.attempts])).toEqual([['EMAIL', 2]]);
    });

    it('pendingPushTimes: only this reader\'s held PUSH rows, oldest first, an overdue one at `from`, nothing beyond `to`', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const b = await person(store);
      const send = await created(store, acc.id, [a.bookId, b.bookId]);
      await store.accountantMessages.claimDue({ now: T0, staleBefore: plus(-10 * MIN), limit: ALL });
      const held = (notBefore: Date | null, channel: 'PUSH' | 'EMAIL' = 'PUSH', status: 'PENDING' | 'SENT' = 'PENDING') => ({ channel, status, reason: null, notBefore });
      const late = plus(5 * 3_600_000);
      const soon = plus(2 * 3_600_000);
      const mine = message(a.bookId, [a.id], 'x', [held(late), held(soon, 'EMAIL')]);
      const other = message(b.bookId, [b.id], 'w', [held(soon)]);
      await store.accountantMessages.materialize({ sendId: send.id, messages: [mine, other], usage: { stamp: stamp(acc.id), cap: null, organizationIds: [a.bookId, b.bookId] }, at: T0 });
      const window = { from: plus(MIN), to: plus(24 * 3_600_000) };
      expect(await store.accountantMessages.pendingPushTimes(a.id, window)).toEqual([late]);
      expect(await store.accountantMessages.pendingPushTimes(b.id, window)).toEqual([soon]);
      // Overdue (its time passed, not yet sent) counts at `from`; beyond `to` it is not planned yet.
      expect(await store.accountantMessages.pendingPushTimes(a.id, { from: plus(6 * 3_600_000), to: plus(7 * 3_600_000) })).toEqual([plus(6 * 3_600_000)]);
      expect(await store.accountantMessages.pendingPushTimes(a.id, { from: plus(MIN), to: plus(3_600_000) })).toEqual([]);
    });

    it('retry: only that client book\'s FAILED rows, never a suppressed one; others untouched; no accountant_messages row', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const b = await person(store);
      const { send, of } = await materialized(store, acc.id, [a, b]);
      const lease = plus(5 * MIN);
      await store.accountantMessages.claimDeliveries({ now: T0, leaseUntil: lease, limit: ALL });
      await store.accountantMessages.finishDelivery({ messageId: of(a.id), recipientUserId: a.id, channel: 'PUSH', leaseUntil: lease, status: 'FAILED', reason: 'PROVIDER_ERROR', providerRef: null, at: T0 });
      await store.accountantMessages.finishDelivery({ messageId: of(b.id), recipientUserId: b.id, channel: 'PUSH', leaseUntil: lease, status: 'FAILED', reason: 'SUPPRESSED', providerRef: null, at: T0 });
      expect(await store.accountantMessages.getSend(acc.id, send.id)).toMatchObject({ status: 'SENT' });
      expect(await store.accountantMessages.retry({ accountantUserId: b.id, sendId: send.id, messageId: of(a.id), notBefore: null, at: T0 })).toBe('not_found');
      expect(await store.accountantMessages.retry({ accountantUserId: acc.id, sendId: randomUUID(), messageId: of(a.id), notBefore: null, at: T0 })).toBe('not_found');
      expect(await store.accountantMessages.retry({ accountantUserId: acc.id, sendId: send.id, messageId: of(b.id), notBefore: null, at: T0 })).toBe('nothing_to_retry');
      expect(await store.accountantMessages.retry({ accountantUserId: acc.id, sendId: send.id, messageId: of(a.id), notBefore: null, at: plus(MIN) })).toBe('retried');
      expect(await store.accountantMessages.getSend(acc.id, send.id)).toMatchObject({ status: 'SENDING' });
      const rows = await store.accountantMessages.rowsOf(send.id);
      const push = (id: string) => rows.find((r) => r.recipientUserId === id)!.deliveries.find((d) => d.channel === 'PUSH');
      expect(push(a.id)).toMatchObject({ status: 'PENDING', attempts: 0 });
      expect(push(b.id)).toMatchObject({ status: 'FAILED', reason: 'SUPPRESSED' });
      expect(own(await store.accountantMessages.claimDeliveries({ now: plus(2 * MIN), leaseUntil: plus(7 * MIN), limit: ALL }), [of(a.id), of(b.id)]).map((d) => d.messageId)).toEqual([of(a.id)]);
      expect(await legacy.rowsOf(store, [a.id, b.id])).toBe(0);
    });

    it('the send view reads each owner\'s thread read: read once their read reaches the message', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const coOwner = await person(store);
      const { send, of } = await materialized(store, acc.id, [a, { bookId: a.bookId, id: coOwner.id }]);
      const thread = (await store.support.getConversationMessage(of(a.id)))!.thread;
      await store.support.markRead({ threadId: thread.id, userId: a.id, at: plus(-MIN) });
      expect((await store.accountantMessages.rowsOf(send.id)).find((r) => r.recipientUserId === a.id)!.readAt).toBeNull();
      await store.support.markRead({ threadId: thread.id, userId: a.id, at: plus(MIN) });
      const rows = await store.accountantMessages.rowsOf(send.id);
      expect(rows.find((r) => r.recipientUserId === a.id)!.readAt).toEqual(plus(MIN));
      expect(rows.find((r) => r.recipientUserId === coOwner.id)!.readAt).toBeNull();
    });
  });

  describe(`${name}: before S5a (MUT-1715, read only; MUT-1997 removes)`, () => {
    it('a delivery still PENDING from an old per-owner row sends that row\'s text; its old id maps to its thread message; finishing it closes the send', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      // The send and its thread message as S1's write-through left them, then the reader's old row with its deliveries.
      const { send, of } = await materialized(store, acc.id, [a], null);
      const legacyId = randomUUID();
      const reader = await person(store);
      await legacy.seed(store, { id: legacyId, sendId: send.id, organizationId: a.bookId, recipientUserId: reader.id, accountantUserId: acc.id, accountantName: 'Hadi', locale: 'en', body: 'Hello Samer', threadMessageId: of(a.id), deliveries: [{ channel: 'EMAIL', status: 'PENDING', reason: null, notBefore: null }], at: T0 });
      const lease = plus(5 * MIN);
      const claimed = own(await store.accountantMessages.claimDeliveries({ now: T0, leaseUntil: lease, limit: ALL }), [of(a.id)]).filter((d) => d.recipientUserId === reader.id);
      expect(claimed).toMatchObject([{ messageId: of(a.id), contentId: legacyId, channel: 'EMAIL', body: 'Hello Samer', locale: 'en', sendId: send.id }]);
      expect(await store.accountantMessages.threadMessageIdOf(reader.id, legacyId)).toBe(of(a.id));
      expect(await store.accountantMessages.threadMessageIdOf(a.id, legacyId)).toBeNull();
      // Finishing the other reader's push too leaves nothing PENDING: the send is SENT (found through the thread message).
      await store.accountantMessages.finishDelivery({ messageId: of(a.id), recipientUserId: a.id, channel: 'PUSH', leaseUntil: lease, status: 'SENT', reason: null, providerRef: null, at: plus(MIN) });
      expect((await store.accountantMessages.getSend(acc.id, send.id))?.status).toBe('SENDING');
      await store.accountantMessages.finishDelivery({ messageId: of(a.id), recipientUserId: reader.id, channel: 'EMAIL', leaseUntil: lease, status: 'SENT', reason: null, providerRef: null, at: plus(MIN) });
      expect((await store.accountantMessages.getSend(acc.id, send.id))?.status).toBe('SENT');
    });
  });

  describe(`${name}: tests to oneself (MUT-1189, MUT-1715)`, () => {
    it('records a usage event only, on no meter; 20 a day counted from those events; another accountant\'s are not these', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const other = await person(store, 'Other');
      const day = { dayFrom: window.dayFrom, dayTo: window.dayTo };
      const record = (accountantId: string, dailyTests = 2, k = 0) =>
        store.accountantMessages.recordTest({
          accountantUserId: accountantId,
          event: usageEvent(stamp(accountantId), { kind: 'ACCOUNTANT_MESSAGE_TEST', detail: null, entityKey: randomUUID(), organizationId: other.bookId }, plus(k * DAY)),
          dailyTests,
          dayFrom: new Date(day.dayFrom.getTime() + k * DAY),
          dayTo: new Date(day.dayTo.getTime() + k * DAY),
        });
      expect(await record(acc.id)).toEqual({ kind: 'created' });
      expect(await record(acc.id)).toEqual({ kind: 'created' });
      expect(await record(acc.id)).toEqual({ kind: 'daily_cap', testsToday: 2 });
      expect(await record(other.id)).toEqual({ kind: 'created' });
      // The next day counts afresh.
      expect(await record(acc.id, 2, 1)).toEqual({ kind: 'created' });
      // No meter moves, no send, no message anywhere.
      expect((await store.usage.countersFor(`user:${acc.id}`, ['2026-12'])).filter((c) => c.count > 0)).toEqual([]);
      expect(await store.accountantMessages.pendingOf(acc.id, { monthFrom: limits(acc.id).monthFrom, monthTo: limits(acc.id).monthTo, ...day })).toEqual({ scheduledThisMonth: 0, sendsToday: 0 });
      expect(await store.support.accountantMessagesOf({ organizationIds: [other.bookId], limit: 10, before: null })).toEqual([]);
      expect(await legacy.rowsOf(store, [acc.id, other.id])).toBe(0);
      const kinds = (await store.usage.byProfile(`user:${acc.id}`, ['2026-12'])).filter((r) => r.kind === 'ACCOUNTANT_MESSAGE_TEST');
      expect(kinds.reduce((n, r) => n + r.events, 0)).toBe(3);
    });
  });

  describe(`${name}: mutes and the prune`, () => {
    it('mutes are per (client, accountant) and idempotent', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const other = await person(store, 'Rana');
      const a = await person(store);
      await store.accountantMessages.setMute({ recipientUserId: a.id, accountantUserId: acc.id, muted: true, source: 'EMAIL', at: T0 });
      await store.accountantMessages.setMute({ recipientUserId: a.id, accountantUserId: acc.id, muted: true, source: 'SETTINGS', at: plus(MIN) });
      expect(await store.accountantMessages.listMutes(a.id)).toEqual([{ accountantUserId: acc.id, source: 'EMAIL', blockedAt: null, createdAt: T0 }]);
      expect([...(await store.accountantMessages.mutedAmong(acc.id, [a.id, other.id]))]).toEqual([a.id]);
      expect([...(await store.accountantMessages.mutedAmong(other.id, [a.id]))]).toEqual([]);
      await store.accountantMessages.setMute({ recipientUserId: a.id, accountantUserId: acc.id, muted: false, source: 'SETTINGS', at: plus(2 * MIN) });
      expect(await store.accountantMessages.listMutes(a.id)).toEqual([]);
    });

    it('prunes old sends and finished deliveries; the thread messages stay with their readers', async () => {
      const store = await makeStore();
      const acc = await person(store, 'Hadi');
      const a = await person(store);
      const { send, of } = await materialized(store, acc.id, [a]);
      const lease = plus(5 * MIN);
      await store.accountantMessages.claimDeliveries({ now: T0, leaseUntil: lease, limit: ALL });
      await store.accountantMessages.finishDelivery({ messageId: of(a.id), recipientUserId: a.id, channel: 'PUSH', leaseUntil: lease, status: 'SENT', reason: null, providerRef: null, at: T0 });
      // prune is global: on a database shared with other contracts it may take their old rows, so only this send's survival is asserted.
      await store.accountantMessages.prune(T0);
      expect(await store.accountantMessages.getSend(acc.id, send.id)).not.toBeNull();
      const pruned = await store.accountantMessages.prune(plus(DAY));
      expect(pruned.sends).toBeGreaterThanOrEqual(1);
      expect(pruned.deliveries).toBeGreaterThanOrEqual(3);
      expect(await store.accountantMessages.getSend(acc.id, send.id)).toBeNull();
      expect((await store.support.getConversationMessage(of(a.id)))?.message.body).toBe('مرحبا سامر');
    });
  });
}
