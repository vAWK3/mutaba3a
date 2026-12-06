import type { SubscriptionChange } from '../billing/stripe/sync.js';
import type { Logger } from '../logger.js';
import { RECEIPTS_ADDRESS } from '../receipt-email/senders.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { Mailer } from './ports.js';

/**
 * MUT-1144 (epic MUT-1067, copy deck §9.6): the account's receipts address goes into two mails the product sends anyway:
 * the welcome of a paid trial and the confirmation of an upgrade. Sent to the payer's account email, in their language,
 * from the Stripe webhook's own news only (a reconcile's first sight of an old subscription is not news), for the paid
 * plans that have receipts by email, and only while EMAIL_RECEIPTS is on. Each is sent once: the mailer's send log keeps
 * the key. Best effort: a failure is logged and never the sync's.
 */
const RECEIPT_TIERS: ReadonlySet<string> = new Set(['SOLO', 'BUSINESS', 'FIRM']);

export type ReceiptsAddressMailKind = 'paid-trial-welcome' | 'upgrade-confirmed';

/** Which mail this change calls for, if any. Pure. */
export function receiptsAddressMailFor(change: SubscriptionChange): ReceiptsAddressMailKind | null {
  if (!change.fromWebhook || !RECEIPT_TIERS.has(change.tier.toUpperCase())) return null;
  if (change.outcome === 'created') return change.status === 'trialing' ? 'paid-trial-welcome' : change.status === 'active' ? 'upgrade-confirmed' : null;
  return change.upgraded ? 'upgrade-confirmed' : null;
}

export interface ReceiptsAddressMailDeps {
  on: boolean;
  store: Pick<LedgerStore, 'users'>;
  mailer: Mailer | undefined;
  logger: Logger;
}

export async function sendReceiptsAddressMail(deps: ReceiptsAddressMailDeps, payerUserId: string, change: SubscriptionChange): Promise<void> {
  const template = receiptsAddressMailFor(change);
  if (!deps.on || !deps.mailer || !template) return;
  const user = await deps.store.users.getById(payerUserId);
  if (!user) return;
  const sent = await deps.mailer.send({
    to: user.email,
    locale: user.locale,
    template,
    vars: { address: RECEIPTS_ADDRESS },
    idempotencyKey: `${template}:${payerUserId}:${change.subscriptionId}:${change.tier.toLowerCase()}`,
  });
  if (sent.status !== 'sent') deps.logger.info({ template, outcome: sent.status }, 'receipts address mail not sent');
}
