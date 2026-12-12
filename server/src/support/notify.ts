import type { Mailer } from '../email/ports.js';
import type { Logger } from '../logger.js';
import type { PushService } from '../push/service.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { SUPPORT_CATEGORIES } from './priority.js';
import { localClockOf, workingMinutesBetween } from './clock.js';
import type { SupportCallRecord, SupportMessageRecord, SupportNudgeStage, SupportOperator, SupportThreadRecord } from './records.js';
import { hashReplyToken, newReplyToken, replyAddressOf } from './inbound-address.js';
import { staffNameOf } from './settings.js';
import { requesterKeyOf } from './limits.js';

/**
 * MUT-1374 (epic MUT-1238, ADR-476, plan D11-D13): what the desk tells people. Everything here is best effort and never
 * throws: a mail or a push is a nudge, never part of the write that asked for it (the thread is saved either way).
 *
 *   opened(thread)            the person's acknowledgement (the reply-by time only, never their text) and an alert to every
 *                             operator: a P1 thread by mail and push, any other thread by push alone
 *   staffReplied(thread, m)   the person gets the staff's reply as a mail and, for an account, a `support_reply` push (MUT-1463; never
 *                             for a note, never when a thread is closed), with
 *                             `Reply-To: reply+<token>@` so answering it lands in the thread (MUT-1242, ADR-477)
 *   nudged(thread, stage)     to the thread's owner, or every operator when nobody owns it: it is close to, or past, its time
 *   callBooked(thread, call)  MUT-1245: the person picked a callback time: to the owner, or every operator (mail and push)
 *   callReminder(thread, call) MUT-1245: a booked call starts in 30 minutes (the sweep, once): the same people
 *
 * A call's alert carries its kind, its time and the console link: never the phone number, never a message's text.
 *
 * Operator alerts carry the category, priority, time and a console link: never a message's text. At most three
 * acknowledgements per address per hour (the public Ask must not relay our mail to anyone); every mail also goes through the
 * mailer's own caps. All of it stays dark while `enabled` (SUPPORT_DESK_ENABLED) is false.
 *
 * MUT-1511 (security review H2): a thread whose mail sender was not verified (MUT-1510) is never acknowledged, so a
 * forged From can't make us mail a stranger; acknowledgements also stop at a desk-wide ceiling an hour; and a requester's
 * P1 threads alert the operators at most once an hour (limits.ts). A skipped alert leaves the thread at the top of the queue.
 */
export const SUPPORT_ACK_PER_ADDRESS_PER_HOUR = 3;
export const SUPPORT_ACK_WINDOW_MS = 3_600_000;

export interface SupportNotifyContext {
  /** The portal's origin; links are `${origin}/support/{id}` (the person) and `${origin}/operator/support/{id}` (operators). */
  origin: string;
  now: Date;
}

export interface SupportNotifier {
  opened(thread: SupportThreadRecord, ctx: SupportNotifyContext): Promise<void>;
  staffReplied(thread: SupportThreadRecord, message: SupportMessageRecord, ctx: SupportNotifyContext): Promise<void>;
  /** How many operators were told. */
  nudged(thread: SupportThreadRecord, stage: SupportNudgeStage, ctx: SupportNotifyContext): Promise<number>;
  /** MUT-1245: how many operators were told the person booked a call. */
  callBooked(thread: SupportThreadRecord, call: SupportCallRecord, ctx: SupportNotifyContext): Promise<number>;
  /** MUT-1245: how many operators were reminded of a call 30 minutes ahead. */
  callReminder(thread: SupportThreadRecord, call: SupportCallRecord, ctx: SupportNotifyContext): Promise<number>;
}

export const SILENT_SUPPORT_NOTIFIER: SupportNotifier = { opened: async () => {}, staffReplied: async () => {}, nudged: async () => 0, callBooked: async () => 0, callReminder: async () => 0 };

/** MUT-1245: `support_alert` push stages beyond the thread's own (0 = P1, 1 = due soon, 2 = late). */
export const CALL_PUSH_STAGE = { booked: 3, reminder: 4 } as const;
/** The `support_alert` stage of a new thread that isn't P1 (a push to every operator; no mail). */
export const NEW_THREAD_PUSH_STAGE = 5;

type NotifyStore = Pick<LedgerStore, 'support' | 'users'>;

export interface SupportNotifierDeps {
  store: NotifyStore;
  mailer: Mailer;
  push: PushService;
  logger: Pick<Logger, 'warn'>;
  /** SUPPORT_DESK_ENABLED. Off = a silent notifier. */
  enabled: boolean;
  /** Acknowledgements per address (default: 3 an hour). */
  ackLimiter: RateLimiter;
  /** MUT-1511: acknowledgements for the whole desk (key `desk`), and P1 alerts per requester. */
  ackCeiling: RateLimiter;
  p1Limiter: RateLimiter;
}

const personLink = (ctx: SupportNotifyContext, thread: SupportThreadRecord) => `${ctx.origin}/support/${thread.id}`;
const consoleLink = (ctx: SupportNotifyContext, thread: SupportThreadRecord) => `${ctx.origin}/operator/support/${thread.id}`;
const linesOf = (body: string) => body.split(/\r?\n/).map((l) => l.trimEnd()).filter((l, i, all) => l !== '' || (i > 0 && all[i - 1] !== ''));

export function createSupportNotifier(deps: SupportNotifierDeps): SupportNotifier {
  if (!deps.enabled) return SILENT_SUPPORT_NOTIFIER;
  const { store, mailer, push, logger } = deps;

  /** Where the person's mail goes: their account's address, else the address they asked from. */
  async function recipientOf(thread: SupportThreadRecord): Promise<string | null> {
    if (thread.userId) return (await store.users.getById(thread.userId))?.email ?? null;
    return thread.requesterEmail;
  }

  async function guarded(what: string, run: () => Promise<void>): Promise<void> {
    try {
      await run();
    } catch (err) {
      logger.warn({ err, event: 'support_notify_failed', what }, 'support notification not sent');
    }
  }

  async function alertOperator(operator: SupportOperator, thread: SupportThreadRecord, stage: 'p1' | SupportNudgeStage, ctx: SupportNotifyContext): Promise<void> {
    const settings = await store.support.settings();
    const vars = {
      category: thread.category,
      priority: thread.priority,
      replyBy: localClockOf(thread.replyBy, settings.timezone),
      minutesLeft: ctx.now.getTime() < thread.replyBy.getTime() ? workingMinutesBetween(ctx.now, thread.replyBy, settings) : null,
      link: consoleLink(ctx, thread),
      incidentProcedure: thread.incidentLink,
    };
    const key = `${thread.id}:${thread.replyBy.getTime()}:${operator.userId}`;
    if (stage === 'p1') await mailer.send({ to: operator.email, template: 'support-alert-p1', locale: operator.locale, vars, idempotencyKey: `support-alert-p1:${key}` });
    else await mailer.send({ to: operator.email, template: 'support-nudge', locale: operator.locale, vars: { ...vars, stage }, idempotencyKey: `support-nudge:${stage}:${key}` });
    await push.notifyUser(
      operator.userId,
      { kind: 'support_alert', vars: { stage: stage === 'p1' ? 0 : stage === 'due_soon' ? 1 : 2, category: SUPPORT_CATEGORIES.indexOf(thread.category) }, data: { threadId: thread.id } },
      ctx.now,
    );
  }

  /**
   * A thread that isn't P1 reaches every operator's phone the moment it opens (push only, no mail): the category and the
   * console link, never the text. Once an hour per requester, like the P1 alert; a thread opened from mail whose sender
   * wasn't verified sends none (the queue count and the morning digest still show it), so a forged From can't buzz phones.
   */
  async function pushNewThread(thread: SupportThreadRecord, ctx: SupportNotifyContext): Promise<void> {
    if (thread.unverifiedSender) return;
    const requester = requesterKeyOf(thread);
    if (requester && !(await deps.p1Limiter.check(`support-new:${requester}`, ctx.now)).allowed) return;
    const category = SUPPORT_CATEGORIES.indexOf(thread.category);
    for (const operator of await store.support.operators()) {
      await guarded('new thread push to one operator', () => push.notifyUser(operator.userId, { kind: 'support_alert', vars: { stage: NEW_THREAD_PUSH_STAGE, category }, data: { threadId: thread.id } }, ctx.now).then(() => undefined));
    }
  }

  /** A nudge goes to the thread's owner, or to every operator when nobody owns it (or the owner is no longer one). */
  async function nudgeRecipients(thread: SupportThreadRecord): Promise<SupportOperator[]> {
    const all = await store.support.operators();
    const owner = thread.ownerId ? all.filter((o) => o.userId === thread.ownerId) : [];
    return owner.length > 0 ? owner : all;
  }

  /** MUT-1245: a call's alert to the owner, or every operator: its kind, time and console link; never the phone. */
  async function callAlert(thread: SupportThreadRecord, call: SupportCallRecord, stage: 'booked' | 'reminder', ctx: SupportNotifyContext): Promise<number> {
    let told = 0;
    await guarded(`call ${stage}`, async () => {
      if (!call.slotAt || call.kind === 'onsite') return;
      const settings = await store.support.settings();
      const vars = { kind: call.kind, at: localClockOf(call.slotAt, settings.timezone), link: consoleLink(ctx, thread) };
      const template = stage === 'booked' ? ('support-call-booked' as const) : ('support-call-reminder' as const);
      for (const operator of await nudgeRecipients(thread)) {
        try {
          await mailer.send({ to: operator.email, template, locale: operator.locale, vars, idempotencyKey: `${template}:${call.id}:${call.slotAt.getTime()}:${operator.userId}` });
          await push.notifyUser(operator.userId, { kind: 'support_alert', vars: { stage: CALL_PUSH_STAGE[stage], category: SUPPORT_CATEGORIES.indexOf(thread.category) }, data: { threadId: thread.id } }, ctx.now);
          told += 1;
        } catch (err) {
          logger.warn({ err, event: 'support_notify_failed', what: `call ${stage} to one operator` }, 'support notification not sent');
        }
      }
    });
    return told;
  }

  return {
    callBooked: (thread, call, ctx) => callAlert(thread, call, 'booked', ctx),
    callReminder: (thread, call, ctx) => callAlert(thread, call, 'reminder', ctx),

    async opened(thread, ctx) {
      await guarded('acknowledgement', async () => {
        if (thread.unverifiedSender) return;
        const to = await recipientOf(thread);
        if (!to) return;
        const { allowed } = await deps.ackLimiter.check(`support-ack:${to.toLowerCase()}`, ctx.now);
        if (!allowed) return;
        if (!(await deps.ackCeiling.check('support-ack:desk', ctx.now)).allowed) return;
        const settings = await store.support.settings();
        await mailer.send({ to, template: 'support-received', locale: thread.locale, vars: { replyBy: localClockOf(thread.replyBy, settings.timezone) }, idempotencyKey: `support-received:${thread.id}` });
      });
      if (thread.priority !== 'P1') {
        await guarded('new thread push', () => pushNewThread(thread, ctx));
        return;
      }
      await guarded('p1 alert', async () => {
        const requester = requesterKeyOf(thread);
        if (requester && !(await deps.p1Limiter.check(`support-p1:${requester}`, ctx.now)).allowed) return;
        for (const operator of await store.support.operators()) await guarded('p1 alert to one operator', () => alertOperator(operator, thread, 'p1', ctx));
      });
    },

    async staffReplied(thread, message, ctx) {
      if (message.kind !== 'reply') return;
      await guarded('reply', async () => {
        const to = await recipientOf(thread);
        if (!to) return;
        const settings = await store.support.settings();
        let staffName: string | null = null;
        if (settings.replyName !== 'team' && message.authorUserId) {
          const [staff] = await store.support.staffNames([message.authorUserId]);
          staffName = staff ? staffNameOf(staff, settings.replyName) : null;
        }
        // MUT-1242: a fresh reply token for this mail; the thread keeps its hash (the previous mail's token stops working).
        const token = newReplyToken();
        await store.support.updateThread(thread.id, { replyTokenHash: hashReplyToken(token) }, ctx.now);
        await mailer.send({
          to,
          replyTo: replyAddressOf(token),
          template: 'support-reply',
          locale: thread.locale as UserLocale,
          vars: { staffName, lines: linesOf(message.body), link: thread.userId ? personLink(ctx, thread) : null },
          idempotencyKey: `support-reply:${message.id}`,
        });
      });
      // MUT-1463: the phone hears of it at once, even with the app open (the app decides what to show). Account requesters
      // only; the category label, never the text. The push service skips a person with no live phone.
      if (!thread.userId) return;
      const userId = thread.userId;
      await guarded('reply push', async () => {
        await push.notifyUser(userId, { kind: 'support_reply', vars: { category: SUPPORT_CATEGORIES.indexOf(thread.category) }, data: { threadId: thread.id } }, ctx.now);
      });
    },

    async nudged(thread, stage, ctx) {
      let told = 0;
      await guarded('nudge', async () => {
        for (const operator of await nudgeRecipients(thread)) {
          try {
            await alertOperator(operator, thread, stage, ctx);
            told += 1;
          } catch (err) {
            logger.warn({ err, event: 'support_notify_failed', what: 'nudge to one operator' }, 'support notification not sent');
          }
        }
      });
      return told;
    },
  };
}
