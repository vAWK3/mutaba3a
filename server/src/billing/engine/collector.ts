import type { BillTo, PaymentMethod } from './contract/engine/types.js';
import type { PaymentLine } from './store.js';

/** What takes the money. Stripe is the one there is (`stripe-collector.ts`); tests have their own. */
export interface Bill {
  /** The payment's id: the same one asked twice is paid once. */
  id: string;
  customer: string;
  billTo: BillTo;
  currency: string;
  lines: readonly PaymentLine[];
  taxMinor: number;
  totalMinor: number;
  /** When it was first asked for. */
  since: Date;
}
export type Collected = { paid: true; stripeInvoiceId: string } | { paid: false };
export interface SavedCard { accountId: string; customer: string; method: PaymentMethod }

export interface Collector {
  /** Found or made; the same account always gets the same one. */
  customer(accountId: string, billTo: BillTo): Promise<string>;
  /** Throws when it isn't known whether it was paid (ask again), or `BillHeld`. */
  collect(bill: Bill): Promise<Collected>;
  cardPage(o: { accountId: string; customer: string; currency: string; returnTo: string }): Promise<{ url: string; expiresAt: string }>;
  /** The card left on a finished page; null for a page that isn't the engine's. */
  savedCard(sessionId: string): Promise<SavedCard | null>;
  invoiceFile(stripeInvoiceId: string): Promise<string>;
}

/** The bill can't be asked for as it is, and asking again won't help. No card was asked. The operator looks at it. */
export class BillHeld extends Error {}
