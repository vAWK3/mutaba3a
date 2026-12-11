/**
 * MUT-1605: has an issued document gone out? Derived from its produced copies, never stored.
 * SENT = MTB3A emailed it (a SEND copy whose delivery did not fail); SHARED = a copy was handed to the phone's
 * share sheet or an email app (SHARE, EMAIL); DOWNLOAD and PRINT copies never count.
 */
export type DeliveryState = 'NOT_SENT' | 'SENT' | 'SHARED';

export interface DeliveryCopy {
  channel: string;
  producedAt: Date;
  /** Set on a SEND copy (MUT-1435): the address it went to. */
  recipient?: string | null;
  /** Set on a SEND copy (MUT-1435): PENDING | SENT | DELIVERED | BOUNCED | FAILED. Null = no delivery row (a partner app's own send). */
  deliveryState?: string | null;
}

/** MUT-1435: what the mail provider told us about the latest SEND copy; null when nothing was sent by MTB3A. */
export type EmailState = 'SENT' | 'DELIVERED' | 'BOUNCED' | 'FAILED';

export interface Delivery {
  state: DeliveryState;
  at: Date | null;
  channel: 'EMAIL' | 'SMS' | 'SHARE' | null;
  to: string | null;
  /** MUT-1435: SENT = the provider accepted it, DELIVERED / BOUNCED from its webhook, FAILED = never handed over. Of the latest SEND copy. */
  emailState: EmailState | null;
}

const NOT_SENT: Delivery = { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null };
const NOT_COUNTED = new Set(['FAILED', 'BOUNCED']);

function emailStateOf(copy: DeliveryCopy | undefined): EmailState | null {
  if (!copy) return null;
  const s = copy.deliveryState;
  return s === 'DELIVERED' || s === 'BOUNCED' || s === 'FAILED' ? s : 'SENT';
}

function latest(copies: readonly DeliveryCopy[]): DeliveryCopy | undefined {
  return copies.reduce<DeliveryCopy | undefined>((best, c) => (!best || c.producedAt.getTime() >= best.producedAt.getTime() ? c : best), undefined);
}

export function deliveryOf(copies: readonly DeliveryCopy[]): Delivery {
  const emailState = emailStateOf(latest(copies.filter((c) => c.channel === 'SEND')));
  const sent = latest(copies.filter((c) => c.channel === 'SEND' && !NOT_COUNTED.has(c.deliveryState ?? '')));
  if (sent) return { state: 'SENT', at: sent.producedAt, channel: (sent.recipient ?? '').startsWith('+') ? 'SMS' : 'EMAIL', to: sent.recipient ?? null, emailState };
  const shared = latest(copies.filter((c) => c.channel === 'SHARE' || c.channel === 'EMAIL'));
  if (shared) return { state: 'SHARED', at: shared.producedAt, channel: 'SHARE', to: null, emailState };
  return { ...NOT_SENT, emailState };
}

/** MUT-1641: how many times MTB3A sent it: the SEND copies whose delivery did not fail or bounce. */
export function sendCountOf(copies: readonly DeliveryCopy[]): number {
  return copies.filter((c) => c.channel === 'SEND' && !NOT_COUNTED.has(c.deliveryState ?? '')).length;
}
