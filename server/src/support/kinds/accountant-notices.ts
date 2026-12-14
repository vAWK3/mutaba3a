import type { ChannelPlan } from '../../accountant-messages/channels.js';
import type { AccountantMessageChannel } from '../../repositories/ports.js';

/**
 * MUT-1732 (MUT-1427 S2b, ADR-508): what a client's message in a conversation sends the accountant. Pure.
 *
 *   APP    always, SENT at once (their inbox).
 *   PUSH   when they have a live phone (and the server can push), else SKIPPED NO_DEVICE. The push says only that a client
 *          wrote: never the text, a name or an amount (push/messages.ts `client_message`).
 *   EMAIL  when they have an address and the accountant-notices mail is on (MUT-615), else MAIL_OFF or NO_EMAIL. Push and
 *          mail both go: accountants work on the web first.
 *   Coalescing: EMAIL only (mail stays batched): per conversation, at most one mail per 15 minutes. A mail still waiting
 *          (PENDING, e.g. held for the morning) or one sent in the last 15 minutes gets no row for this message.
 *   MUT-1984 (ADR-559): PUSH is never throttled. Every message gets its push at once; quick follow-ups collapse on the
 *          phone into one notification per conversation (the push's collapse key), not by withholding the push.
 *   Quiet hours (MUT-1405's rule, 21:00 to 08:30 Asia/Jerusalem): push and mail wait for `sendableAt`; the app row never.
 *          `urgent` (Ask for help on a refused or held issue, MUT-1952): the push ignores quiet hours; the mail still waits.
 *   An inactive account gets the app row only.
 */
export const CLIENT_NOTICE_WINDOW_MS = 15 * 60_000;

export interface AccountantFacts {
  active: boolean;
  hasPush: boolean;
  mailWanted: boolean;
  hasEmail: boolean;
}

export type NoticeChannel = Exclude<AccountantMessageChannel, 'APP' | 'WHATSAPP'>;

export interface NoticePlan {
  /** The rows to write for this message. */
  rows: ChannelPlan[];
  /** The channels that would have gone but are covered by a waiting or recent notice. */
  coalesced: NoticeChannel[];
}

export function clientNoticePlan(facts: AccountantFacts, now: Date, sendableAt: Date, covered: ReadonlySet<NoticeChannel>, urgent = false): NoticePlan {
  const app: ChannelPlan = { channel: 'APP', status: 'SENT', reason: null, notBefore: null };
  if (!facts.active) return { rows: [app, skipped('PUSH', 'INACTIVE'), skipped('EMAIL', 'INACTIVE')], coalesced: [] };
  const wait = sendableAt.getTime() > now.getTime() ? sendableAt : null;
  const wanted: ChannelPlan[] = [
    facts.hasPush ? pending('PUSH', urgent ? null : wait) : skipped('PUSH', 'NO_DEVICE'),
    !facts.mailWanted ? skipped('EMAIL', 'MAIL_OFF') : !facts.hasEmail ? skipped('EMAIL', 'NO_EMAIL') : pending('EMAIL', wait),
  ];
  const coalesced = wanted.filter((p) => p.channel === 'EMAIL' && p.status === 'PENDING' && covered.has('EMAIL')).map((p) => p.channel as NoticeChannel);
  return { rows: [app, ...wanted.filter((p) => !coalesced.includes(p.channel as NoticeChannel))], coalesced };
}

function pending(channel: NoticeChannel, wait: Date | null): ChannelPlan {
  return { channel, status: 'PENDING', reason: wait ? 'QUIET_HOURS_DEFERRED' : null, notBefore: wait };
}

function skipped(channel: NoticeChannel, reason: 'INACTIVE' | 'NO_DEVICE' | 'MAIL_OFF' | 'NO_EMAIL'): ChannelPlan {
  return { channel, status: 'SKIPPED', reason, notBefore: null };
}
