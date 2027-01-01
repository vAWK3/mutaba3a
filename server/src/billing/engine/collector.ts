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
  /** What earlier bills too small to charge left owing (MUT-2827), as the payer was shown it. The card is asked for the total and, at most, this. */
  carriedMinor: number;
  /** When it was first asked for. */
  since: Date;
  /** MUT-2748: the operator found this invoice paid for it. It is read, and the card is never asked. */
  paidBy?: string;
}
/** `carriedMinor`: what was charged beside the total. `leftMinor`: what is owed after it: all of it when it was too small to charge. */
export type Collected = { paid: true; stripeInvoiceId: string; carriedMinor?: number; leftMinor?: number } | { paid: false };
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

/** The bill can't be asked for as it is, and asking again won't help. No card was asked. The operator looks at it.
 * `taken`: Stripe has settled it all the same, and this is how. */
export class BillHeld extends Error {
  constructor(message?: string, readonly taken?: Extract<Collected, { paid: true }>) { super(message); }
}
