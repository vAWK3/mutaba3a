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
 *   Coalescing: per conversation and channel, at most one notice per 15 minutes. A channel with a notice still waiting
 *          (PENDING, e.g. held for the morning) or one sent in the last 15 minutes gets no row for this message.
 *   Quiet hours (MUT-1405's rule, 21:00 to 08:30 Asia/Jerusalem): push and mail wait for `sendableAt`; the app row never.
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

export function clientNoticePlan(facts: AccountantFacts, now: Date, sendableAt: Date, covered: ReadonlySet<NoticeChannel>): NoticePlan {
  const app: ChannelPlan = { channel: 'APP', status: 'SENT', reason: null, notBefore: null };
  if (!facts.active) return { rows: [app, skipped('PUSH', 'INACTIVE'), skipped('EMAIL', 'INACTIVE')], coalesced: [] };
  const wait = sendableAt.getTime() > now.getTime() ? sendableAt : null;
  const wanted: ChannelPlan[] = [
    facts.hasPush ? pending('PUSH', wait) : skipped('PUSH', 'NO_DEVICE'),
    !facts.mailWanted ? skipped('EMAIL', 'MAIL_OFF') : !facts.hasEmail ? skipped('EMAIL', 'NO_EMAIL') : pending('EMAIL', wait),
  ];
  const coalesced = wanted.filter((p) => p.status === 'PENDING' && covered.has(p.channel as NoticeChannel)).map((p) => p.channel as NoticeChannel);
  return { rows: [app, ...wanted.filter((p) => !coalesced.includes(p.channel as NoticeChannel))], coalesced };
}

function pending(channel: NoticeChannel, wait: Date | null): ChannelPlan {
  return { channel, status: 'PENDING', reason: wait ? 'QUIET_HOURS_DEFERRED' : null, notBefore: wait };
}

function skipped(channel: NoticeChannel, reason: 'INACTIVE' | 'NO_DEVICE' | 'MAIL_OFF' | 'NO_EMAIL'): ChannelPlan {
  return { channel, status: 'SKIPPED', reason, notBefore: null };
}
