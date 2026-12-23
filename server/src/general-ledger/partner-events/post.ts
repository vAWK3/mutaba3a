import { randomUUID } from 'node:crypto';
import { closedMonthAmong, PeriodClosed } from '../../close/period.js';
import { todayIn } from '../../dates.js';
import { ApiError } from '../../errors.js';
import type { Currency } from '../../money.js';
import type { IntegrationProvider, LedgerStore } from '../../repositories/ports.js';
import { assertInBooks, postingRefusal } from '../chart.js';
import { linesOf, reversalOf } from '../engine.js';
import type { GlEntry, ProposedLine } from '../journal.js';
import { resolveAccount } from '../mappings.js';
import type { ChartSnapshot, GlAccount, GlBooks } from '../records.js';
import type { PartnerJournalTx, PartnerLedgerEvent } from './records.js';
import { eventTypeOf, type EventLine, type PartnerEventKind } from './types.js';

/**
 * MUT-1290 (ADR-565): from a partner app's business event to one journal entry. Everything about one event happens in one
 * transaction under the books' lock: the event, its entry, the entry it corrects and the outbox rows, or none of them. A
 * refusal stores nothing, so the app may send the same event again once the reason is gone.
 */
type Chart = Pick<ChartSnapshot, 'accounts' | 'mappings'>;

export const mappingKey = (provider: IntegrationProvider, type: string, role: string) => `${provider}:${type}:${role}`;

/** The account a role posts to: the accountant's mapping, else the role's default; null when neither says. */
export function roleAccount(chart: Chart, provider: IntegrationProvider, type: PartnerEventKind, role: string): GlAccount | null {
  const mapped = resolveAccount(chart, 'PARTNER_EVENT', mappingKey(provider, type, role));
  if (mapped) return mapped;
  const fallback = eventTypeOf(type).defaultOf(role);
  if (!fallback) return null;
  if ('sameAs' in fallback) return roleAccount(chart, provider, fallback.sameAs.type as PartnerEventKind, fallback.sameAs.role);
  if ('role' in fallback) return chart.accounts.find((a) => a.systemRole === fallback.role) ?? null;
  if ('map' in fallback) return resolveAccount(chart, fallback.map, fallback.key);
  const account = 'code' in fallback ? chart.accounts.find((a) => a.code === fallback.code) : undefined;
  return account && !postingRefusal(chart.accounts, account.id) ? account : null;
}

export interface NewPartnerEvent
  extends Pick<PartnerLedgerEvent, 'organizationId' | 'provider' | 'eventId' | 'type' | 'schemaVersion' | 'occurredOn' | 'currency' | 'externalId' | 'label' | 'branchKey' | 'deviceKey' | 'payload' | 'fingerprint' | 'credential' | 'credentialId'> {
  /** The event id this one corrects. */
  supersedes: string | null;
}

export interface ReceivedEvent {
  event: PartnerLedgerEvent;
  replayed: boolean;
}

interface OpenBooks {
  books: GlBooks;
  chart: Chart;
  closedThroughMonth: string | null;
  today: string;
  at: Date;
}

const invalid = (message: string, details: Record<string, unknown>) => new ApiError('VALIDATION_FAILED', message, details);

function assertOpen(closedThroughMonth: string | null, date: string): void {
  const month = closedMonthAmong(closedThroughMonth, [date]);
  if (month) throw new PeriodClosed(month, closedThroughMonth!);
}

/** The books, locked. Null: not open (a replay still running counts as not open: its history is not in yet). */
async function openBooks(tx: PartnerJournalTx, organizationId: string, at: Date): Promise<OpenBooks | null> {
  const books = await tx.books(organizationId);
  if (books?.status !== 'ACTIVE') return null;
  const { closedThroughMonth, timezone } = await tx.lock(organizationId);
  return { books, chart: await tx.chart(organizationId), closedThroughMonth, today: todayIn(timezone, at), at };
}

export async function receiveEvent(tx: PartnerJournalTx, input: NewPartnerEvent, at: Date): Promise<ReceivedEvent> {
  const { supersedes, ...sent } = input;
  const { organizationId, provider } = sent;
  const open = await openBooks(tx, organizationId, at);
  if (!open) throw new ApiError('NOT_FOUND', 'Not found');

  const known = await tx.event(organizationId, provider, sent.eventId);
  if (known && known.fingerprint !== sent.fingerprint) throw new ApiError('IDEMPOTENCY_KEY_REUSED', 'This Idempotency-Key was already used with a different event');
  if (known) return { event: known, replayed: true };

  const refusal = eventTypeOf(sent.type).refusal(sent.payload);
  if (refusal) throw invalid('The event’s figures do not add up', { field: 'payload', reason: refusal });
  const corrected = supersedes === null ? null : await correctable(tx, sent, supersedes);
  assertInBooks(open.books, sent.occurredOn, 'occurredOn');
  assertOpen(open.closedThroughMonth, sent.occurredOn);

  const event: PartnerLedgerEvent = {
    ...sent, id: randomUUID(), status: 'HELD', heldRoles: [], entryId: null, supersedesId: corrected?.id ?? null,
    answer: { status: 'held', entryNumber: null, entryDate: null, roles: [] }, version: 1, receivedAt: at, updatedAt: at,
  };
  const outcome = await post(tx, open, event);
  if (outcome.kind === 'NO_RATE') throw invalid('No exchange rate is stored for this currency', { field: 'currency', reason: 'NO_RATE' });
  if (outcome.kind === 'POSTED') return { event: outcome.event, replayed: false };

  const held: PartnerLedgerEvent = { ...event, heldRoles: outcome.roles, answer: { ...event.answer, roles: outcome.roles } };
  // What it corrects never reached the books: this one waits in its place. A posted one stays until the correction posts.
  if (corrected?.status === 'HELD') await settle(tx, open, corrected);
  await tx.saveEvent(held);
  await announce(tx, held, at);
  return { event: held, replayed: false };
}

/** The event a correction names: the app's own, of the same type, and not corrected before. */
async function correctable(tx: PartnerJournalTx, sent: Pick<NewPartnerEvent, 'organizationId' | 'provider' | 'type'>, eventId: string): Promise<PartnerLedgerEvent> {
  const event = await tx.event(sent.organizationId, sent.provider, eventId);
  if (!event) throw invalid('No such event to correct', { field: 'supersedes', reason: 'UNKNOWN_EVENT' });
  if (event.type !== sent.type) throw invalid('A correction is of the same type as the event it corrects', { field: 'supersedes', reason: 'OTHER_TYPE' });
  const successor = await tx.successorOf(sent.organizationId, event.id);
  if (successor) throw new ApiError('CONFLICT', 'This event was already corrected; correct the later one', { reason: 'ALREADY_SUPERSEDED', eventId: successor.eventId });
  return event;
}

type Outcome = { kind: 'POSTED'; event: PartnerLedgerEvent } | { kind: 'HELD'; roles: string[] } | { kind: 'NO_RATE' };

/** Posts the event and saves it, after undoing what it corrects. Anything but POSTED has written nothing. */
async function post(tx: PartnerJournalTx, open: OpenBooks, event: PartnerLedgerEvent): Promise<Outcome> {
  const { books, chart, at } = open;
  const missing = new Set<string>();
  const lines = netted(eventTypeOf(event.type).lines(event.payload, books)).flatMap((line): ProposedLine[] => {
    const accountId = accountOf(line.to);
    if (!accountId) return [];
    const below = line.amountMinor < 0n;
    const side = below ? (line.side === 'DEBIT' ? 'CREDIT' : 'DEBIT') : line.side;
    return [{ to: { accountId }, side, amountMinor: below ? -line.amountMinor : line.amountMinor, currency: event.currency, dimensions: { branchKey: event.branchKey, deviceKey: event.deviceKey } }];
  });
  if (missing.size > 0) return { kind: 'HELD', roles: [...missing].sort() };
  const posting = await linesOf(tx, chart, books.homeCurrency as Currency, { entryDate: event.occurredOn, gap: 'ROUNDING', lines: withoutMovesInPlace(lines) });
  if (!posting) return { kind: 'NO_RATE' };

  await undoCorrected(tx, open, event);
  let entry: GlEntry | null = null;
  // Under two lines nothing moved: a reconciliation with nothing to reconcile.
  if (posting.length >= 2) {
    entry = await tx.insert({
      id: randomUUID(), organizationId: event.organizationId, entryDate: event.occurredOn, kind: 'PARTNER', sourceType: null, sourceId: null, sourceVersion: null, sourceKey: `partner:${event.id}`, fingerprint: null,
      reversalOfId: null, documentRef: null, memo: event.label ?? event.externalId, actorType: 'PARTNER', actorId: null, partnerEventId: event.id, postedAt: at, lines: posting,
    });
  }
  const wasHeld = event.heldRoles.length > 0;
  const posted: PartnerLedgerEvent = {
    ...event, status: 'POSTED', heldRoles: [], entryId: entry?.id ?? null, updatedAt: at, version: wasHeld ? event.version + 1 : event.version,
    // The first answer stays the first answer: an event that was held keeps replaying "held".
    answer: wasHeld ? event.answer : { status: 'posted', entryNumber: entry?.number ?? null, entryDate: entry?.entryDate ?? null, roles: [] },
  };
  await tx.saveEvent(posted);
  await announce(tx, posted, at);
  return { kind: 'POSTED', event: posted };

  function accountOf(to: EventLine['to']): string | null {
    if (typeof to === 'string') {
      const account = roleAccount(chart, event.provider, event.type, to);
      if (!account) missing.add(mappingKey(event.provider, event.type, to));
      return account?.id ?? null;
    }
    if ('accountId' in to) return to.accountId;
    const account = 'role' in to ? chart.accounts.find((a) => a.systemRole === to.role) : resolveAccount(chart, to.map, to.key);
    if (!account) throw new Error('general ledger: the chart lacks a system account');
    return account.id;
  }
}

/** One line per role and side, and none of zero. */
function netted(lines: readonly EventLine[]): EventLine[] {
  const byRole = new Map<string, EventLine>();
  for (const line of lines) {
    const key = JSON.stringify([line.to, line.side]);
    byRole.set(key, { ...line, amountMinor: (byRole.get(key)?.amountMinor ?? 0n) + line.amountMinor });
  }
  return [...byRole.values()].filter((line) => line.amountMinor !== 0n);
}

/** Lines on one account that only undo each other move nothing: card money already recorded in clearing stays there. */
function withoutMovesInPlace(lines: readonly ProposedLine[]): ProposedLine[] {
  const net = new Map<string, bigint>();
  const idOf = (l: ProposedLine) => (l.to as { accountId: string }).accountId;
  for (const l of lines) net.set(idOf(l), (net.get(idOf(l)) ?? 0n) + (l.side === 'DEBIT' ? l.amountMinor : -l.amountMinor));
  return lines.filter((l) => net.get(idOf(l)) !== 0n);
}

/**
 * Walks back along what the event corrects, to the last one that posted: events held in between never reached the books, so
 * the one before them is still there to undo.
 */
async function undoCorrected(tx: PartnerJournalTx, open: OpenBooks, event: PartnerLedgerEvent): Promise<void> {
  let beforeId = event.supersedesId;
  while (beforeId) {
    const before = await tx.eventById(event.organizationId, beforeId);
    if (!before) throw new Error('general ledger: a correction names an event that is not there');
    if (before.status !== 'REVERSED') await settle(tx, open, before);
    beforeId = before.status === 'POSTED' ? null : before.supersedesId;
  }
}

/** A corrected event is over: its entry, if it has one, is reversed on its own date, or today when that month is closed. */
async function settle(tx: PartnerJournalTx, open: OpenBooks, event: PartnerLedgerEvent): Promise<void> {
  const { closedThroughMonth, today, at } = open;
  if (event.entryId) {
    const entry = await tx.entry(event.organizationId, event.entryId);
    if (!entry) throw new Error('general ledger: a partner event names an entry that is not there');
    const date = closedMonthAmong(closedThroughMonth, [entry.entryDate]) ? today : entry.entryDate;
    assertOpen(closedThroughMonth, date);
    await tx.insert(reversalOf(entry, date, at, { actorType: 'PARTNER', actorId: null }));
  }
  const over: PartnerLedgerEvent = { ...event, status: 'REVERSED', heldRoles: [], version: event.version + 1, updatedAt: at };
  await tx.saveEvent(over);
  await announce(tx, over, at);
}

const ANNOUNCED = { POSTED: 'ledger_event.posted', HELD: 'ledger_event.held', REVERSED: 'ledger_event.reversed' } as const;
const announce = (tx: PartnerJournalTx, { organizationId, provider, id, status, version }: PartnerLedgerEvent, at: Date) =>
  tx.announce({ organizationId, provider, type: ANNOUNCED[status], entityId: id, version, at });

/**
 * After a mapping changed: posts the held events that can post now, oldest first, each in a transaction of its own. One
 * still missing a role, a rate or an open month keeps waiting. Returns what posted.
 */
export async function releaseHeldEvents(store: LedgerStore, organizationId: string, at: Date): Promise<PartnerLedgerEvent[]> {
  const posted: PartnerLedgerEvent[] = [];
  for (const { id } of await store.generalLedger.heldPartnerEvents(organizationId)) {
    const released = await store.generalLedger.partner(organizationId, async (tx) => {
      const open = await openBooks(tx, organizationId, at);
      const event = open && (await tx.eventById(organizationId, id));
      if (event?.status !== 'HELD' || closedMonthAmong(open!.closedThroughMonth, [event.occurredOn])) return null;
      const outcome = await post(tx, open!, event);
      if (outcome.kind === 'POSTED') return outcome.event;
      // One role mapped, others still missing: the list the accountant reads says what is left.
      if (outcome.kind === 'HELD' && outcome.roles.join() !== event.heldRoles.join()) await tx.saveEvent({ ...event, heldRoles: outcome.roles, updatedAt: at });
      return null;
    }).catch((error: unknown) => {
      // Its correction would have to be dated in a closed month: it waits.
      if (error instanceof PeriodClosed) return null;
      throw error;
    });
    if (released) posted.push(released);
  }
  return posted;
}
