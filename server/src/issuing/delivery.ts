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
  /** Set on a SEND copy (MUT-1184/MUT-1435): PENDING | DELIVERED | FAILED. */
  deliveryState?: string | null;
}

export interface Delivery {
  state: DeliveryState;
  at: Date | null;
  channel: 'EMAIL' | 'SHARE' | null;
  to: string | null;
}

const NOT_SENT: Delivery = { state: 'NOT_SENT', at: null, channel: null, to: null };

function latest(copies: readonly DeliveryCopy[]): DeliveryCopy | undefined {
  return copies.reduce<DeliveryCopy | undefined>((best, c) => (!best || c.producedAt.getTime() >= best.producedAt.getTime() ? c : best), undefined);
}

export function deliveryOf(copies: readonly DeliveryCopy[]): Delivery {
  const sent = latest(copies.filter((c) => c.channel === 'SEND' && c.deliveryState !== 'FAILED'));
  if (sent) return { state: 'SENT', at: sent.producedAt, channel: 'EMAIL', to: sent.recipient ?? null };
  const shared = latest(copies.filter((c) => c.channel === 'SHARE' || c.channel === 'EMAIL'));
  if (shared) return { state: 'SHARED', at: shared.producedAt, channel: 'SHARE', to: null };
  return NOT_SENT;
}
