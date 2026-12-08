import { verifiedFrom } from '../email/inbound/attribute.js';
import { fromAddress, type ResolveTxt } from '../email/inbound/auth.js';
import { allHeaders, bodyText, firstHeader, htmlToText, leafParts, parseMime, splitMessage, toBinary, unfold, type Message, type MimePart } from '../email/inbound/mime.js';
import type { Logger } from '../logger.js';
import type { LedgerStore, UserLocale } from '../repositories/ports.js';
import { personPlanOf } from '../usage/plan-of.js';
import { hashReplyToken, supportRecipientOf } from './inbound-address.js';
import { mayOpenThread, requesterKeyOf, type SupportLimiters } from './limits.js';
import type { SupportNotifier } from './notify.js';
import { stripReply } from './reply-parser.js';
import type { SupportMessageRecord, SupportThreadRecord } from './records.js';
import { openThread, personWrites, type SupportEvents } from './service.js';

/**
 * MUT-1242 (epic MUT-1238, ADR-477, plan D15): mail to the desk's two addresses, after the receipts pipeline's webhook and
 * Cloud Task have verified and stored it (the same door as receipts and invoice copies: no second inbound path).
 *
 * MUT-1510 (security review H1): the From is trusted only when it authenticates, by the receipts pipeline's own rule
 * (attribute.ts `verifiedFrom`: Cloudflare's verdict and our DMARC, both aligned passes). Mail that fails it opens a
 * separate "Sender not verified" thread: never under an account (so staff see no account summary), never joined to an
 * existing thread, never acknowledged (notify.ts).
 *
 *   reply+<token>@   the token's thread, when the sender is verified AND is that thread's requester: the person's message
 *                    (the thread opens again, with a new reply-by). Anything else opens a NEW thread flagged
 *                    `unverified_sender`; the original is never touched.
 *   support@         a verified known account's address opens a thread under that person; a verified unknown address
 *                    opens one with `requesterEmail`. Both are acknowledged (the notifier's own caps).
 *   a stale token    (replaced, or the thread was reopened) is handled as support@: by sender.
 *
 * MUT-1511 (H2): a verified sender is limited per address, an unverified one against the desk-wide ceiling, and a new
 * thread counts against the person's own cap (limits.ts). Dropped mail is counted in the log line, never stored.
 *
 * Text only: the quoted history and the signature are cut (reply-parser.ts), attachments are dropped and the thread gets
 * one system line. A Message-ID is stored once; auto-replies and bounces are ignored.
 */
/** The system line's body is a code: the surfaces that show the thread word it (ar, en, he). */
export const SUPPORT_ATTACHMENT_DROPPED = 'attachment_dropped';

export type SupportInboundOutcome = 'NOT_SUPPORT' | 'OFF' | 'UNREADABLE' | 'AUTO_REPLY' | 'DUPLICATE' | 'RATE_LIMITED' | 'EMPTY' | 'APPENDED' | 'OPENED' | 'OPENED_UNVERIFIED';

export interface SupportInboundDeps {
  store: LedgerStore;
  notifier: SupportNotifier;
  events: SupportEvents;
  /** MUT-1511: per verified sender, the desk-wide unverified ceiling, and the person's new-thread cap. */
  limits: Pick<SupportLimiters, 'mailPerSender' | 'unverifiedMail' | 'personHour' | 'personDay'>;
  /** MUT-1510: DNS for DKIM and DMARC (the receipts pipeline's resolver). */
  resolveTxt: ResolveTxt;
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
  /** dev-inbound only (never mounted in production): the From is taken as verified, as for receipts (QA route). */
  trustFrom?: boolean;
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
  const verified = task.trustFrom === true || (await verifiedFrom(msg, deps.resolveTxt)).verified;
  const now = deps.now();
  const gate = verified ? await deps.limits.mailPerSender.check(`support-inbound:${from.address}`, now) : await deps.limits.unverifiedMail.check('support-inbound-unverified', now);
  if (!gate.allowed) return done('RATE_LIMITED');
  const body = stripReply(textOf(root));
  if (body === '') return done('EMPTY');
  const mail = { from: from.address, body, externalId, dropped: attachmentCount(root) > 0, now };

  if (!verified) return done(await openByMail(deps, { ...mail, unverified: true }));
  if (route.kind === 'reply') {
    const thread = await deps.store.support.byReplyTokenHash(hashReplyToken(route.token));
    if (thread && (await requesterEmailOf(deps.store, thread)) === from.address) {
      await personWrites(deps.store, thread, { userId: thread.userId, body, now, externalId, keepReplyToken: true });
      if (mail.dropped) await systemLine(deps, thread.id, now);
      return done('APPENDED');
    }
    if (thread) return done(await openByMail(deps, { ...mail, unverified: true }));
  }
  return done(await openByMail(deps, { ...mail, unverified: false }));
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
  // MUT-1511: a verified sender's new thread counts against that person's cap (the same one the app's Ask uses).
  if (!input.unverified) {
    const key = requesterKeyOf({ userId: known?.id ?? null, requesterEmail: input.from })!;
    if (!(await mayOpenThread(deps.limits, key, input.now)).allowed) return 'RATE_LIMITED';
  }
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
