/**
 * MUT-1957: the store-reading side of `nextStepAfterMoney`. One call per money-in answer: it reads the profile's due
 * inputs once, finds the payment's due item through `documentsDue`, and asks the pure rule. It never writes.
 */
import type { Context } from 'hono';
import type { AppEnv } from '../auth/middleware.js';
import { ApiError } from '../errors.js';
import type { LedgerStore } from '../repositories/ports.js';
import { issuingProfileOf } from '../routes/issuing.js';
import { documentsDueOf } from './issuer-pack.js';
import { preferenceOf } from './documents-due.js';
import { nextStepAfterMoney, nextStepDocumentOf, type NextAttempt, type NextStep, type NextStepDocument } from './next-step.js';

export type NextStepView = NextStep<NextStepDocument>;
export type NextAttemptRecord = NextAttempt<NextStepDocument>;

/** One entry of a batch answer (`issues[]`) as the attempt the rule reads. */
export interface BatchIssueLike {
  status: 'issued' | 'not_requested' | 'not_due' | 'held' | 'failed';
  reason: string | null;
  document: NextStepDocument | null;
}
export function attemptOfIssue(i: BatchIssueLike): NextAttemptRecord {
  if (i.status === 'issued' && i.document) return { status: 'issued', document: i.document };
  if (i.status === 'held' || i.status === 'failed') return { status: i.status, reason: i.reason ?? i.status };
  return i.status === 'not_requested' ? { status: 'not_requested' } : { status: 'none' };
}

/** The payment's own step from its entries' answers: a refusal first, then issued, then the request's own word. */
export function paymentAttempt(issues: readonly BatchIssueLike[]): NextAttemptRecord {
  const refused = issues.find((i) => i.status === 'held' || i.status === 'failed');
  if (refused) return attemptOfIssue(refused);
  const issued = issues.find((i) => i.status === 'issued' && i.document);
  if (issued) return attemptOfIssue(issued);
  const first = issues[0];
  return first ? attemptOfIssue(first) : { status: 'none' };
}

export interface NextStepRequest {
  paymentId: string;
  customerId: string | null;
  /** One Owed of a lump sum: the item for that entry's share. */
  receivableId?: string;
  skipCustomer?: boolean;
  /** The client's "Offer to issue after saving"; absent means on. */
  offerAfterSaving?: boolean;
  attempt: NextAttemptRecord;
}

/** The profile when invoicing applies to it for this caller; null where it is off, issued elsewhere, or the caller may not read it. */
async function invoicingProfile(store: LedgerStore, c: Context<AppEnv>) {
  try {
    const organization = await issuingProfileOf(store, c, 'read');
    return organization.issuesInvoicesElsewhere === true ? null : organization;
  } catch (err) {
    if (err instanceof ApiError) return null;
    throw err;
  }
}

export async function nextStepFor(store: LedgerStore, c: Context<AppEnv>, req: NextStepRequest): Promise<NextStepView> {
  const organization = await invoicingProfile(store, c);
  const attempt: NextAttempt<NextStepDocument> = req.attempt.status === 'issued' ? { status: 'issued', document: nextStepDocumentOf(req.attempt.document) } : req.attempt;  if (!organization) return nextStepAfterMoney({ invoicing: false, customerId: req.customerId, skipCustomer: false, preference: 'ON_PAYMENT', notForInvoice: false, due: null, taxInvoiceFirstWaiting: false, attempt, offerAfterSaving: true });
  const [inputs, due] = await Promise.all([store.issuing.dueInputs(organization.id), documentsDueOf(store, organization)]);
  const payment = inputs.payments.find((p) => p.id === req.paymentId);
  const preference = preferenceOf(inputs, req.customerId);
  const items = due.filter((d) => d.entry.kind === 'payment' && d.entry.id === req.paymentId);
  const item = (req.receivableId ? items.find((d) => d.shareOf === req.receivableId) : null) ?? items.find((d) => !d.shareOf) ?? items[0] ?? null;
  const owedWithoutInvoice = (payment?.allocations ?? []).some((a) => {
    const r = inputs.receivables.find((x) => x.id === a.receivableId);
    return !!r && !r.documented && !r.externalInvoice;
  });
  return nextStepAfterMoney({
    invoicing: true,
    customerId: req.customerId,
    skipCustomer: req.skipCustomer === true,
    preference,
    notForInvoice: payment?.notForInvoice ?? false,
    due: item,
    taxInvoiceFirstWaiting: preference === 'TAX_INVOICE_FIRST' && owedWithoutInvoice,
    attempt,
    offerAfterSaving: req.offerAfterSaving !== false,
  });
}
