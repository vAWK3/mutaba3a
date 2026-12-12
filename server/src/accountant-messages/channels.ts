import type { AccountantMessageChannel, AccountantMessageDeliveryReason, AccountantMessageDeliveryStatus } from '../repositories/ports.js';

/**
 * MUT-981 (epic MUT-977, ADR draft C): which channels one message goes on, for one owner of one client book. Pure.
 *
 *   APP    always, SENT the moment the message is written (the client's list).
 *   PUSH   when the owner has a live phone (and the server has a sender), else SKIPPED NO_DEVICE.
 *   EMAIL  when the owner has no live phone, or has not claimed the account (a provisioned account the accountant set
 *          up), and has not muted this accountant (MUTED), and has not turned accountant notices off (MAIL_OFF, MUT-615).
 *          With a live phone on a claimed account: SKIPPED HAS_PUSH.
 *   An owner whose account is not ACTIVE gets the app row only (INACTIVE).
 * Push and email in quiet hours wait (`notBefore`, the next 08:30); the app row never waits. WhatsApp is MUT-988.
 */
export interface RecipientFacts {
  active: boolean;
  /** A live device session with a push token, on a server that can push. */
  hasPush: boolean;
  /** The owner set a password or signed in at least once. */
  claimed: boolean;
  /** The owner muted this accountant's messages (push, email and WhatsApp; MUT-1712). */
  muted: boolean;
  /** MUT-615: the owner's accountant-notices category is on. */
  mailWanted: boolean;
  hasEmail: boolean;
}

export interface ChannelPlan {
  channel: AccountantMessageChannel;
  status: AccountantMessageDeliveryStatus;
  reason: AccountantMessageDeliveryReason | null;
  notBefore: Date | null;
}

export function channelPlanFor(facts: RecipientFacts, now: Date, sendableAt: Date): ChannelPlan[] {
  const app: ChannelPlan = { channel: 'APP', status: 'SENT', reason: null, notBefore: null };
  if (!facts.active) {
    return [app, skipped('PUSH', 'INACTIVE'), skipped('EMAIL', 'INACTIVE')];
  }
  const wait = sendableAt.getTime() > now.getTime() ? sendableAt : null;
  const pending = (channel: AccountantMessageChannel): ChannelPlan => ({ channel, status: 'PENDING', reason: wait ? 'QUIET_HOURS_DEFERRED' : null, notBefore: wait });
  // MUT-1712: a mute stops push and email (Basel 2026-12-11); the app row stays.
  const push = facts.muted ? skipped('PUSH', 'MUTED') : facts.hasPush ? pending('PUSH') : skipped('PUSH', 'NO_DEVICE');
  return [app, push, emailPlan(facts, pending)];
}

function emailPlan(facts: RecipientFacts, pending: (channel: AccountantMessageChannel) => ChannelPlan): ChannelPlan {
  if (facts.muted) return skipped('EMAIL', 'MUTED');
  if (facts.hasPush && facts.claimed) return skipped('EMAIL', 'HAS_PUSH');
  if (!facts.mailWanted) return skipped('EMAIL', 'MAIL_OFF');
  if (!facts.hasEmail) return skipped('EMAIL', 'NO_EMAIL');
  return pending('EMAIL');
}

function skipped(channel: AccountantMessageChannel, reason: AccountantMessageDeliveryReason): ChannelPlan {
  return { channel, status: 'SKIPPED', reason, notBefore: null };
}

/** The channels a recipient row would use, as the Check step shows them ("app", "push", "email"). */
export function channelsUsed(plan: readonly ChannelPlan[]): ('app' | 'push' | 'email')[] {
  return plan.filter((p) => p.status !== 'SKIPPED').map((p) => p.channel.toLowerCase() as 'app' | 'push' | 'email');
}

/** A failure the accountant may retry: anything but a suppressed address (a bounce or a complaint, ADR-174 d4). */
export function retryable(reason: AccountantMessageDeliveryReason | null): boolean {
  return reason !== 'SUPPRESSED';
}
