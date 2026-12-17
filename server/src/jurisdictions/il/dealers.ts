import type { DealerType, IssuedDocType } from '../../issuing/types.js';
import type { DealerRule, JurisdictionPack, NextStepRule } from '../pack.js';
import { dealerTypeOf } from '../../tax-identity/business-type.js';

/**
 * MUT-743 (moved from the portal's and the phone's hard-coded lists): Israel's business types (LICENSED = עוסק מורשה,
 * EXEMPT = עוסק פטור, COMPANY = חברה, NONPROFIT = עמותה), what each may issue, and what the issue drawer starts with.
 * One table: the dealer rule (`refusal`) is derived from `issues`, so what the clients show and what the server accepts
 * cannot disagree. MUT-662 (comment 13435): an exempt dealer issues receipts and payment requests, not tax documents.
 * MUT-1975: every business type issues quotes (a quote is not a tax document). MUT-2143 (ADR-639): and delivery notes
 * (a farmer may be a licensed or an exempt dealer, Addendum 12); offered only when the profile's `deliveryNotes` is on
 * (the rules route and the issue route read it), so the pack lists it for every type.
 */
const EVERYTHING: readonly IssuedDocType[] = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'CREDIT_NOTE', 'QUOTE', 'DELIVERY_NOTE'];

/**
 * MUT-1975 (ADR-627, Basel D-B7 2026-12-14): what a quote converts into. An exempt dealer issues no tax document, so its
 * quote becomes a payment request or, paid on the spot, a receipt (N6: the recommended default, unconfirmed by Basel).
 */
const REGISTERED_QUOTE_TARGETS: readonly IssuedDocType[] = ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT'];
const EXEMPT_QUOTE_TARGETS: readonly IssuedDocType[] = ['PAYMENT_REQUEST', 'RECEIPT'];

/**
 * MUT-2152 (ADR-637): Israel's flow map, `.claude/designs/mut-2132/flow-map.md` (a draft until the accountant reviews it;
 * DOCUMENT_FLOW stays off until then). A quote is issued into each of its targets, the one the client's documents
 * preference names first. A transaction invoice (300) is settled by a tax invoice/receipt (320; an exempt dealer: a
 * receipt) per payment, which refers to it (ADR-271). A tax invoice (305) is paid by receipts (400) that refer to it, and
 * may be credited while money is still owed. A 320, a 400 and a credit note end their chain.
 *
 * Basel answered the flow map's questions 1 and 2 on 2026-12-17 (yes). MUT-2167 (ADR-642): a registered business's
 * receipt that no tax document stands behind gets a tax invoice for its amount (main): it posts nothing, its VAT counts
 * once, from the 305. MUT-2168: a transaction invoice (300) with money still to collect may take a tax invoice for its
 * open amount (other): it bills the 300's Owed and closes the 300, so no 320 after it reports the VAT twice.
 *
 * MUT-2143 (ADR-639): a delivery note has no step until "tax invoice from delivery notes" (MUT-2173, waits for the
 * accountant's answer to the flow map's Q3); it carries no money, so it never takes RECORD_PAYMENT (pack contract).
 */
const quoteSteps = (targets: readonly IssuedDocType[]): NextStepRule[] => targets.map((to) => ({ from: 'QUOTE', when: 'OPEN', action: 'ISSUE_FROM_QUOTE', to, main: 'BY_PREFERENCE' }));
const REGISTERED_NEXT_STEPS: readonly NextStepRule[] = [
  ...quoteSteps(REGISTERED_QUOTE_TARGETS),
  { from: 'PAYMENT_REQUEST', when: 'OPEN', action: 'RECORD_PAYMENT', to: 'TAX_INVOICE_RECEIPT', main: true },
  // MUT-2168 (ADR-642, flow-map question 2, Basel 2026-12-17): a tax invoice for the open amount closes the 300.
  { from: 'PAYMENT_REQUEST', when: 'OPEN', action: 'ISSUE', to: 'TAX_INVOICE' },
  { from: 'TAX_INVOICE', when: 'OPEN', action: 'RECORD_PAYMENT', to: 'RECEIPT', main: true },
  { from: 'TAX_INVOICE', when: 'OPEN', action: 'ISSUE', to: 'CREDIT_NOTE' },
  // MUT-2167 (ADR-642, flow-map question 1, Basel 2026-12-17): a receipt no tax document stands behind gets its tax invoice.
  { from: 'RECEIPT', when: 'WITHOUT_TAX_DOCUMENT', action: 'ISSUE', to: 'TAX_INVOICE', main: true },
];
const EXEMPT_NEXT_STEPS: readonly NextStepRule[] = [
  ...quoteSteps(EXEMPT_QUOTE_TARGETS),
  { from: 'PAYMENT_REQUEST', when: 'OPEN', action: 'RECORD_PAYMENT', to: 'RECEIPT', main: true },
];

const registered = (value: DealerType): DealerRule => ({
  value,
  labelKey: `IL.${value}`,
  issues: EVERYTHING,
  exemptFromVat: false,
  defaultType: 'TAX_INVOICE',
  entryTypes: { owed: ['TAX_INVOICE', 'PAYMENT_REQUEST'], received: ['TAX_INVOICE_RECEIPT', 'RECEIPT'] },
  quoteTargets: REGISTERED_QUOTE_TARGETS,
  nextSteps: REGISTERED_NEXT_STEPS,
});

export const IL_DEALER_TYPES: readonly DealerRule[] = [
  registered('LICENSED'),
  { value: 'EXEMPT', labelKey: 'IL.EXEMPT', issues: ['RECEIPT', 'PAYMENT_REQUEST', 'QUOTE', 'DELIVERY_NOTE'], exemptFromVat: true, defaultType: 'RECEIPT', entryTypes: { owed: ['PAYMENT_REQUEST'], received: ['RECEIPT'] }, quoteTargets: EXEMPT_QUOTE_TARGETS, nextSteps: EXEMPT_NEXT_STEPS },
  registered('COMPANY'),
  registered('NONPROFIT'),
];

const BY_VALUE = new Map(IL_DEALER_TYPES.map((d) => [d.value, d]));

export const IL_DEALER: Pick<JurisdictionPack['dealer'], 'types' | 'exemptFromVat' | 'refusal' | 'vatTypeOf'> = {
  types: IL_DEALER_TYPES,
  exemptFromVat: (dealer) => BY_VALUE.get(dealer)?.exemptFromVat === true,
  refusal: (dealer, docType) =>
    BY_VALUE.get(dealer)?.issues.includes(docType) === false
      ? { reason: 'EXEMPT_DEALER_TAX_INVOICE', message: 'an exempt dealer (עוסק פטור) issues receipts and payment requests, not tax invoices' }
      : null,
  // MUT-1406 (ADR-474 d2): a partnership (שותפות) issues and files VAT as a licensed dealer.
  vatTypeOf: dealerTypeOf,
};
