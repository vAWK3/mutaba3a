import { randomUUID } from 'node:crypto';
import type { AccountantPlanConfig } from '../billing/accountant-plan.js';
import { limitsOf } from '../billing/plan-limits-store.js';
import type { Mailer } from '../email/ports.js';
import { mailOffToken } from '../email/mail-off-token.js';
import { mailWanted, unsubscribeHeaders } from '../email/unsubscribe.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { AccountantMessageDeliveryReason, AccountantMessageSendRecord, ClaimedAccountantMessageDelivery, LedgerStore, NewAccountantMessage, UsageStamp } from '../repositories/ports.js';
import { hardCapOf } from '../usage/caps.js';
import { personPlanOf } from '../usage/plan-of.js';
import { userSubjectKey } from '../usage/subject.js';
import { muteLinks } from './mute-token.js';
import { readableBooksOf, resolveBooks } from './recipients.js';
import { accountantSideOf, accountantStaffOf, clientChannelsOnly, routedSideOf } from '../support/kinds/accountant-side.js';
import type { ThreadEvents } from '../support/kinds/events.js';
import { accountantSenderName, clientSenderName } from './sender-name.js';
import { DELIVERIES_PER_RUN, DELIVERY_LEASE_MS, SENDS_PER_RUN, STALE_SEND_MS } from './rules.js';

/**
 * MUT-981 (epic MUT-977, plan §Dispatch): the dispatcher, every minute (POST /jobs/v1/accountant-messages/dispatch) and
 * right after a send-now (fire and forget). On the store beneath every guard.
 *
 *   1. Claim due sends (SCHEDULED -> SENDING; a SENDING one claimed over 10 minutes ago is taken again).
 *   2. Per send: the confirmed client books still readable (a grant that ended is left out), each owner's filled text
 *      and channels, then `materialize`: the usage (one unit per client book, the cap checked and consumed in the same
 *      transaction) and the messages, once. Over the cap nothing is written and the send is FAILED (CAPPED).
 *   3. Deliver up to 200 PENDING push and email rows that are due, each held by a lease. Email carries the idempotency key
 *      `acct-msg:<message>:EMAIL`, so a crash between sending and recording never mails twice. A push has no such key:
 *      a push hold that ran out (a crashed run) ends FAILED (INTERRUPTED) instead of pushing again; the accountant may retry it.
 *
 * Logs ids and counts only: never a message's text, a name or an address. The push and mail name the other side (MUT-1815).
 */
export interface DispatchDeps {
  store: LedgerStore;
  push: PushService;
  mailer: Mailer;
  logger: Pick<Logger, 'info' | 'warn' | 'error'>;
  /** The portal's origin, for the email's links. */
  origin: string;
  pepper: string;
  accountantPlan?: AccountantPlanConfig;
  /**
   * MUT-1711 (ACCOUNTANT_THREADS, ADR-508): each send's messages also land in the client's accountant thread (the per-owner
   * rows stay as they are for one release: the push and the mail are written from them, byte for byte), and once per
   * process the messages written while the switch was off move over. Off: exactly as before.
   */
  threads?: boolean;
  /** MUT-1711: the server event `accountant_thread_message` (a log line until the API has a PostHog sink). */
  threadEvents?: Pick<ThreadEvents, 'message'>;
  now: Date;
}

/** MUT-1711: the catch-up runs once per process while the switch is on (each send moves its own messages after it). */
let caughtUp = false;
export function resetThreadCatchUpForTests(): void {
  caughtUp = false;
}

export interface DispatchSummary {
  sends: number;
  messages: number;
  capped: number;
  delivered: { sent: number; failed: number; skipped: number };
}

const BODY_MAX = 1200;

export async function runDispatch(deps: DispatchDeps): Promise<DispatchSummary> {
  const summary: DispatchSummary = { sends: 0, messages: 0, capped: 0, delivered: { sent: 0, failed: 0, skipped: 0 } };
  if (deps.threads && !caughtUp) {
    try {
      const moved = await deps.store.accountantMessages.toThreads({ sendId: null });
      caughtUp = true;
      if (moved > 0) deps.logger.info({ event: 'accountant_threads_caught_up', moved }, 'accountant messages moved onto threads');
    } catch (err) {
      deps.logger.error({ err, event: 'accountant_threads_catch_up_failed' }, 'accountant messages not moved onto threads');
    }
  }
  const claimed = await deps.store.accountantMessages.claimDue({ now: deps.now, staleBefore: new Date(deps.now.getTime() - STALE_SEND_MS), limit: SENDS_PER_RUN });
  for (const send of claimed) {
    try {
      const result = await materializeSend(deps, send);
      summary.sends += 1;
      if (result.kind === 'materialized') {
        summary.messages += result.messages;
        if (deps.threads) await writeThrough(deps, send.id, result.deferred);
      }
      if (result.kind === 'capped') {
        summary.capped += 1;
        deps.logger.warn({ event: 'accountant_message_capped', sendId: send.id, used: result.used, cap: result.cap }, 'accountant message send over the monthly cap');
      }
    } catch (err) {
      // The send stays SENDING; the next run takes it again after STALE_SEND_MS.
      deps.logger.error({ err, event: 'accountant_message_send_failed', sendId: send.id }, 'accountant message send not written');
    }
  }
  const leaseUntil = new Date(deps.now.getTime() + DELIVERY_LEASE_MS);
  const deliveries = await deps.store.accountantMessages.claimDeliveries({ now: deps.now, leaseUntil, limit: DELIVERIES_PER_RUN });
  for (const delivery of deliveries) {
    let outcome: Outcome;
    try {
      outcome = await deliver(deps, delivery);
    } catch (err) {
      deps.logger.error({ err, event: 'accountant_message_delivery_threw', messageId: delivery.messageId, channel: delivery.channel }, 'accountant message not delivered');
      outcome = { status: 'FAILED', reason: 'PROVIDER_ERROR', providerRef: null };
    }
    await deps.store.accountantMessages.finishDelivery({ messageId: delivery.messageId, recipientUserId: delivery.recipientUserId, channel: delivery.channel, leaseUntil, ...outcome, at: deps.now });
    summary.delivered[outcome.status === 'SENT' ? 'sent' : outcome.status === 'FAILED' ? 'failed' : 'skipped'] += 1;
  }
  return summary;
}

async function materializeSend(deps: DispatchDeps, send: AccountantMessageSendRecord) {
  if (send.materializedAt !== null) return { kind: 'already' as const };
  const { store, now } = deps;
  const readable = new Set(await readableBooksOf({ store, ...(deps.accountantPlan ? { accountantPlan: deps.accountantPlan } : {}), pushEnabled: deps.push.enabled }, send.accountantUserId, now));
  // A grant that ended since the send was made: that client book is left out (and not counted).
  const still = send.recipientProfileIds.filter((id) => readable.has(id));
  const books = await resolveBooks({ store, pushEnabled: deps.push.enabled }, still, { accountantUserId: send.accountantUserId, bodies: send.bodies, sendAt: now, now });
  const accountantName = (await store.users.getById(send.accountantUserId))?.displayName ?? '';
  // MUT-1814: an owner who is also on the book's accountant side (the sender, another accountant) gets the app row only.
  const staffOf = new Map(await Promise.all(books.map(async (book) => [book.profileId, (await accountantStaffOf({ store }, book.profileId)).add(send.accountantUserId)] as const)));
  const messages: NewAccountantMessage[] = books.flatMap((book) =>
    book.owners
      .filter((owner) => owner.text !== null && owner.text.length > 0)
      .map((owner) => ({
        id: randomUUID(),
        organizationId: book.profileId,
        recipientUserId: owner.userId,
        accountantName: accountantName.slice(0, 120),
        locale: owner.locale,
        body: owner.text!.slice(0, BODY_MAX),
        missingVars: owner.missing,
        deliveries: clientChannelsOnly(owner.channels, staffOf.get(book.profileId)!.has(owner.userId)),
      })),
  );
  const counted = [...new Set(messages.map((m) => m.organizationId))];
  const plan = await personPlanOf(store, send.accountantUserId, now);
  const limits = await limitsOf(store, now);
  const stamp: UsageStamp = { subjectKey: userSubjectKey(send.accountantUserId), plan, door: 'JOB', actorUserId: send.accountantUserId, limits };
  const result = await store.accountantMessages.materialize({ sendId: send.id, messages, usage: { stamp, cap: hardCapOf(plan, 'ACCT_MESSAGES', null, limits), organizationIds: counted }, at: now });
  // MUT-1711: which books' push and email wait for the morning (the server event's `deferred`).
  const deferred = new Map(counted.map((id) => [id, messages.some((m) => m.organizationId === id && m.deliveries.some((d) => d.status === 'PENDING' && d.notBefore !== null))]));
  return result.kind === 'materialized' ? { ...result, deferred } : result;
}

/**
 * MUT-1711: the send's rows onto the threads, at once (the backfill function for this send: one thread message per book,
 * the first owner's row keeps its id, the other owners' deliveries point at it). A failure leaves the per-owner rows,
 * which still deliver, and the next process's catch-up moves them.
 */
async function writeThrough(deps: DispatchDeps, sendId: string, deferred: ReadonlyMap<string, boolean>): Promise<void> {
  try {
    await deps.store.accountantMessages.toThreads({ sendId });
    for (const waits of deferred.values()) deps.threadEvents?.message({ from: 'broadcast', deferred: waits });
  } catch (err) {
    deps.logger.error({ err, event: 'accountant_thread_write_through_failed', sendId }, 'accountant send not moved onto threads');
  }
}

interface Outcome {
  status: 'SENT' | 'FAILED' | 'SKIPPED';
  reason: AccountantMessageDeliveryReason | null;
  providerRef: string | null;
}

async function deliver(deps: DispatchDeps, d: ClaimedAccountantMessageDelivery): Promise<Outcome> {
  if (d.channel === 'PUSH') return deliverPush(deps, d);
  if (d.channel === 'EMAIL') return deliverEmail(deps, d);
  // WhatsApp arrives with MUT-988; until then a row never reaches here as PENDING.
  return { status: 'SKIPPED', reason: 'NO_DEVICE', providerRef: null };
}

/** MUT-1732: the push's ids for the app (strings only): the profile always, the conversation once there is one. */
function threadData(d: ClaimedAccountantMessageDelivery): Record<string, string> {
  return { profileId: d.organizationId, ...(d.threadId ? { threadId: d.threadId } : {}) };
}

/** MUT-1984: one notification per conversation (the thread, else the client's profile): at most 64 bytes, an id and nothing else. */
const collapseKeyOf = (d: ClaimedAccountantMessageDelivery): string => `thread:${d.threadId ?? d.organizationId}`;

/** MUT-1732: a client's message reaches the accountant only while they are still on the profile's accountant side. */
async function stillTheAccountant(deps: DispatchDeps, d: ClaimedAccountantMessageDelivery): Promise<boolean> {
  const resolver = { store: deps.store, ...(deps.accountantPlan ? { accountantPlan: deps.accountantPlan } : {}), pushEnabled: deps.push.enabled };
  // MUT-1550: the person the alert was routed to (an account manager or an office owner) counts as the accountant here.
  if ((await routedSideOf(resolver, d.organizationId, deps.now)).some((r) => r.userId === d.recipientUserId)) return true;
  return (await accountantSideOf(resolver, d.organizationId, deps.now)).includes(d.recipientUserId);
}

async function deliverPush(deps: DispatchDeps, d: ClaimedAccountantMessageDelivery): Promise<Outcome> {
  // At most once: a hold taken before (a run that crashed mid-send) may have pushed already.
  if (d.attempts > 1) return { status: 'FAILED', reason: 'INTERRUPTED', providerRef: null };
  if (!deps.push.enabled) return { status: 'SKIPPED', reason: 'NO_DEVICE', providerRef: null };
  if (d.fromClient) return deliverClientPush(deps, d);
  // MUT-1711: a client who blocked the accountant gets nothing outside the app (a block exists only with ACCOUNTANT_THREADS).
  if (d.accountantUserId && (await deps.store.accountantMessages.blockedAmong(d.accountantUserId, [d.recipientUserId])).has(d.recipientUserId)) return { status: 'SKIPPED', reason: 'MUTED', providerRef: null };
  // MUT-1712: a mute made after the send stops the push too.
  if (d.accountantUserId && (await deps.store.accountantMessages.mutedAmong(d.accountantUserId, [d.recipientUserId])).has(d.recipientUserId)) return { status: 'SKIPPED', reason: 'MUTED', providerRef: null };
  // `contentId`: the reader's own row while one exists (MUT-1711). MUT-1732: the data also names the profile and, once moved
  // onto a thread, the conversation. MUT-1815: the office or accountant by name.
  const sender = d.accountantUserId ? await accountantSenderName(deps.store, d.accountantUserId, d.organizationId) : '';
  const result = await deps.push.notifyUser(d.recipientUserId, { kind: 'accountant_message', vars: {}, names: { sender }, data: { messageId: d.contentId, ...threadData(d) }, momentId: 'push.accountant_message', eventKey: d.contentId }, deps.now);
  return pushOutcome(result);
}

function pushOutcome(result: { sent: number; failed: number }): Outcome {
  if (result.sent > 0) return { status: 'SENT', reason: null, providerRef: null };
  if (result.failed > 0) return { status: 'FAILED', reason: 'PROVIDER_ERROR', providerRef: null };
  return { status: 'SKIPPED', reason: 'NO_DEVICE', providerRef: null };
}

/** MUT-1732: a client wrote to the accountant (no text or amount; MUT-1815: the client's name); its data opens the conversation. */
async function deliverClientPush(deps: DispatchDeps, d: ClaimedAccountantMessageDelivery): Promise<Outcome> {
  if (!(await stillTheAccountant(deps, d))) return { status: 'SKIPPED', reason: 'GRANT_ENDED', providerRef: null };
  const sender = await clientSenderName(deps.store, d.organizationId, d.accountantUserId);
  // MUT-1984 (ADR-559): every message pushes at once; a conversation's quick follow-ups collapse into one notification (its key).
  const result = await deps.push.notifyUser(d.recipientUserId, { kind: 'accountant_thread_reply', vars: {}, names: { sender }, data: { messageId: d.contentId, ...threadData(d) }, collapseKey: collapseKeyOf(d) }, deps.now);
  return pushOutcome(result);
}

/** MUT-1732: the accountant's mail for a client's message: the profile's name and one link to the conversation, never the text. */
async function deliverClientEmail(deps: DispatchDeps, d: ClaimedAccountantMessageDelivery): Promise<Outcome> {
  const { store } = deps;
  const [accountant, organization] = await Promise.all([store.users.getById(d.recipientUserId), store.organizations.getById(d.organizationId)]);
  if (!accountant || accountant.status !== 'ACTIVE' || accountant.closure !== null || !organization) return { status: 'SKIPPED', reason: 'INACTIVE', providerRef: null };
  if (!(await stillTheAccountant(deps, d))) return { status: 'SKIPPED', reason: 'GRANT_ENDED', providerRef: null };
  if (!mailWanted(accountant.mailPrefs, 'accountantNotices')) return { status: 'SKIPPED', reason: 'MAIL_OFF', providerRef: null };
  const origin = deps.origin.replace(/\/+$/, '');
  const result = await deps.mailer.send({
    to: accountant.email,
    template: 'client-message',
    locale: accountant.locale,
    vars: { profileName: await clientSenderName(store, d.organizationId, d.accountantUserId), link: `${origin}/client-books?talk=${d.organizationId}`, offLink: `${origin}/mail-off?mail=accountant-notices#${mailOffToken(deps.pepper, accountant.id)}` },
    headers: unsubscribeHeaders(origin, 'accountant-notices', deps.pepper, accountant.id),
    idempotencyKey: `client-msg:${d.contentId}:${d.recipientUserId}:EMAIL`,
  });
  return mailOutcome(result);
}

async function deliverEmail(deps: DispatchDeps, d: ClaimedAccountantMessageDelivery): Promise<Outcome> {
  if (d.fromClient) return deliverClientEmail(deps, d);
  const { store } = deps;
  const [person, accountant, muted] = await Promise.all([
    store.users.getById(d.recipientUserId),
    d.accountantUserId ? store.users.getById(d.accountantUserId) : Promise.resolve(null),
    d.accountantUserId ? store.accountantMessages.mutedAmong(d.accountantUserId, [d.recipientUserId]) : Promise.resolve(new Set<string>()),
  ]);
  if (!person || person.status !== 'ACTIVE' || person.closure !== null) return { status: 'SKIPPED', reason: 'INACTIVE', providerRef: null };
  // Read again at delivery: a mute or a mail choice made after the send still holds.
  if (!d.accountantUserId) return { status: 'SKIPPED', reason: 'INACTIVE', providerRef: null };
  if (muted.has(person.id)) return { status: 'SKIPPED', reason: 'MUTED', providerRef: null };
  if (!mailWanted(person.mailPrefs, 'accountantNotices')) return { status: 'SKIPPED', reason: 'MAIL_OFF', providerRef: null };
  const origin = deps.origin.replace(/\/+$/, '');
  const { offLink, headers } = muteLinks(origin, deps.pepper, person.id, d.accountantUserId);
  const result = await deps.mailer.send({
    to: person.email,
    template: 'accountant-message',
    locale: d.locale,
    vars: { accountantName: await accountantSenderName(store, d.accountantUserId, d.organizationId), lines: linesOf(d.body), link: `${origin}/messages/${d.contentId}`, offLink },
    idempotencyKey: `acct-msg:${d.contentId}:EMAIL`,
    headers,
    ...(accountant?.email ? { replyTo: accountant.email } : {}),
  });
  return mailOutcome(result);
}

function mailOutcome(result: Awaited<ReturnType<Mailer['send']>>): Outcome {
  switch (result.status) {
    case 'sent':
      return { status: 'SENT', reason: null, providerRef: result.id.slice(0, 128) };
    case 'duplicate':
      return { status: 'SENT', reason: null, providerRef: null };
    case 'suppressed':
      return { status: 'FAILED', reason: 'SUPPRESSED', providerRef: null };
    case 'refused':
      return { status: 'FAILED', reason: 'NO_EMAIL', providerRef: null };
    default:
      return { status: 'FAILED', reason: 'PROVIDER_ERROR', providerRef: null };
  }
}

/** The text as the mail's paragraphs: one per non-empty line. */
export function linesOf(body: string): string[] {
  return body
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length > 0);
}
