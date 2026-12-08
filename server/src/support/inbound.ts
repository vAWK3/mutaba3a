import { fromAddress } from '../email/inbound/auth.js';
import { allHeaders, bodyText, firstHeader, htmlToText, leafParts, parseMime, splitMessage, toBinary, unfold, type Message, type MimePart } from '../email/inbound/mime.js';
import type { Logger } from '../logger.js';
import type { RateLimiter } from '../rate-limit.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { personPlanOf } from '../usage/plan-of.js';
import { hashReplyToken, supportRecipientOf } from './inbound-address.js';
import type { SupportNotifier } from './notify.js';
import { stripReply } from './reply-parser.js';
import type { SupportMessageRecord, SupportThreadRecord } from './records.js';
import { openThread, personWrites, type SupportEvents } from './service.js';

/**
 * MUT-1242 (epic MUT-1238, ADR-477, plan D15): mail to the desk's two addresses, after the receipts pipeline's webhook and
 * Cloud Task have verified and stored it (the same door as receipts and invoice copies: no second inbound path).
 *
 *   reply+<token>@   the token's thread, when the From is that thread's requester: the person's message (the thread opens
 *                    again, with a new reply-by). Any other From opens a NEW thread flagged `unverified_sender`; the
 *                    original is never touched, because From alone is never trusted to write into a thread.
 *   support@         a known account's address opens a thread under that person; an unknown address opens one with
 *                    `requesterEmail`. Both are acknowledged (the notifier's own cap).
 *   a stale token    (replaced, or the thread was reopened) is handled as support@: by sender.
 *
 * Text only: the quoted history and the signature are cut (reply-parser.ts), attachments are dropped and the thread gets
 * one system line. A Message-ID is stored once; auto-replies and bounces are ignored; each sender is rate limited.
 */
export const SUPPORT_INBOUND_PER_SENDER_PER_HOUR = 10;
export const SUPPORT_INBOUND_WINDOW_MS = 3_600_000;
/** The system line's body is a code: the surfaces that show the thread word it (ar, en, he). */
export const SUPPORT_ATTACHMENT_DROPPED = 'attachment_dropped';

export type SupportInboundOutcome = 'NOT_SUPPORT' | 'OFF' | 'UNREADABLE' | 'AUTO_REPLY' | 'DUPLICATE' | 'RATE_LIMITED' | 'EMPTY' | 'APPENDED' | 'OPENED' | 'OPENED_UNVERIFIED';

export interface SupportInboundDeps {
  store: LedgerStore;
  notifier: SupportNotifier;
  events: SupportEvents;
  /** Per sender address. */
  limiter: RateLimiter;
  logger: Pick<Logger, 'info'>;
  /** SUPPORT_DESK_ENABLED. */
  enabled: boolean;
  /** The portal's origin, for the acknowledgement's context; '' when unset. */
  origin: string;
  now: () => Date;
}

export interface SupportInboundTask {
  envelope: { from: string; to: string };
  /** The Worker's signed SHA-256 of the Message-ID, the fallback key when the header is missing. */
  messageIdHash?: string;
  raw: Uint8Array;
}

/** Whether a desk address takes mail (the webhook refuses the others at SMTP: 410). */
export function supportAddressTakesMail(to: string, enabled: boolean): 'not_support' | 'accept' | 'refuse' {
  if (!supportRecipientOf(to)) return 'not_support';
  return enabled ? 'accept' : 'refuse';
}

const AUTO_PRECEDENCE = new Set(['bulk', 'junk', 'list', 'auto_reply']);

/** An automatic reply or a bounce: never a person writing (RFC 3834, vacation and delivery-status mail). */
export function isAutomatic(msg: Pick<Message, 'headers'>, root: MimePart, envelopeFrom: string): boolean {
  const value = (key: string) => unfold(firstHeader(msg, key)?.value ?? '').toLowerCase();
  const autoSubmitted = value('auto-submitted');
  if (autoSubmitted !== '' && autoSubmitted !== 'no') return true;
  if (firstHeader(msg, 'x-autoreply') || firstHeader(msg, 'x-autorespond') || allHeaders(msg, 'x-auto-response-suppress').some((h) => /\b(oof|autoreply|all)\b/i.test(h.value))) return true;
  if (AUTO_PRECEDENCE.has(value('precedence'))) return true;
  if (root.contentType === 'multipart/report') return true;
  const sender = envelopeFrom.trim().replace(/^<|>$/g, '').toLowerCase();
  return sender === '' || /^(mailer-daemon|postmaster)@/.test(sender);
}

const normalize = (email: string) => email.trim().toLowerCase();

/** The attachments a message carried: leaves that are neither its text nor its HTML. */
function attachmentCount(root: MimePart): number {
  return leafParts(root).filter((p) => p.disposition === 'attachment' || p.filename !== null || !/^text\/(plain|html)$/.test(p.contentType)).length;
}

function messageIdOf(msg: Message, task: SupportInboundTask): string | null {
  const id = unfold(firstHeader(msg, 'message-id')?.value ?? '').toLowerCase();
  if (id !== '') return id.slice(0, 300);
  return task.messageIdHash ? `hash:${task.messageIdHash}` : null;
}

function textOf(root: MimePart): string {
  return (bodyText(root, 'plain') ?? htmlToText(bodyText(root, 'html') ?? '')).trim();
}

export async function processSupportMail(deps: SupportInboundDeps, task: SupportInboundTask): Promise<SupportInboundOutcome> {
  const route = supportRecipientOf(task.envelope.to);
  if (!route) return 'NOT_SUPPORT';
  const done = (outcome: SupportInboundOutcome): SupportInboundOutcome => {
    deps.logger.info({ event: 'support_mail_received', outcome }, 'support_mail_received');
    return outcome;
  };
  if (!deps.enabled) return done('OFF');
  const msg = splitMessage(toBinary(task.raw));
  if (msg.refused) return done('UNREADABLE');
  const root = parseMime(msg);
  if (isAutomatic(msg, root, task.envelope.from)) return done('AUTO_REPLY');
  const from = fromAddress(msg);
  if (from.error !== undefined) return done('UNREADABLE');
  const externalId = messageIdOf(msg, task);
  if (externalId && (await deps.store.support.externalIdSeen(externalId))) return done('DUPLICATE');
  const now = deps.now();
  if (!(await deps.limiter.check(`support-inbound:${from.address}`, now)).allowed) return done('RATE_LIMITED');
  const body = stripReply(textOf(root));
  if (body === '') return done('EMPTY');
  const dropped = attachmentCount(root) > 0;

  if (route.kind === 'reply') {
    const thread = await deps.store.support.byReplyTokenHash(hashReplyToken(route.token));
    if (thread && (await requesterEmailOf(deps.store, thread)) === from.address) {
      await personWrites(deps.store, thread, { userId: thread.userId, body, now, externalId, keepReplyToken: true });
      if (dropped) await systemLine(deps, thread.id, now);
      return done('APPENDED');
    }
    if (thread) return done(await openByMail(deps, { from: from.address, body, externalId, dropped, now, unverified: true }));
  }
  return done(await openByMail(deps, { from: from.address, body, externalId, dropped, now, unverified: false }));
}

/** The address a thread's mail is for: its person's account address, else the one it was asked from. */
async function requesterEmailOf(store: LedgerStore, thread: SupportThreadRecord): Promise<string | null> {
  const email = thread.userId ? (await store.users.getById(thread.userId))?.email : thread.requesterEmail;
  return email ? normalize(email) : null;
}

async function openByMail(deps: SupportInboundDeps, input: { from: string; body: string; externalId: string | null; dropped: boolean; now: Date; unverified: boolean }): Promise<SupportInboundOutcome> {
  // An unverified sender never gets a thread under an account: the address is claimed by a stranger as far as we know.
  const user = input.unverified ? null : await deps.store.users.findByEmail(normalize(input.from));
  const known = user?.status === 'ACTIVE' ? user : null;
  const locale: UserLocale = known?.locale ?? 'ar';
  const { thread } = await openThread(deps.store, deps.events, {
    userId: known?.id ?? null,
    requesterEmail: known ? null : input.from,
    organizationId: null,
    locale,
    category: 'other',
    body: input.body,
    channel: 'email',
    context: undefined,
    plan: known ? await personPlanOf(deps.store, known.id, input.now) : null,
    now: input.now,
    externalId: input.externalId,
    unverifiedSender: input.unverified,
  });
  if (input.dropped) await systemLine(deps, thread.id, input.now);
  await deps.notifier.opened(thread, { origin: deps.origin, now: input.now });
  return input.unverified ? 'OPENED_UNVERIFIED' : 'OPENED';
}

async function systemLine(deps: SupportInboundDeps, threadId: string, now: Date): Promise<SupportMessageRecord | null> {
  const written = await deps.store.support.appendMessage({ threadId, message: { authorKind: 'system', authorUserId: null, kind: 'message', body: SUPPORT_ATTACHMENT_DROPPED, draftUsed: false, createdAt: now }, patch: {} });
  return written?.message ?? null;
}
