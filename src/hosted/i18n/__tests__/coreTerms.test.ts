import { describe, expect, it } from 'vitest';
import en from '../en.json';
import coreAr from '../core/ar.json';
import coreEn from '../core/en.json';
import coreHe from '../core/he.json';

/**
 * MUT-2743 (ADR-785): a business whose country has no rules of its own never reads Israel's words. Every string that names
 * VAT, a tax invoice, the Tax Authority, an allocation number, withholding or a dealer is either in the core overlay or
 * here, with why no such business meets it. A new one fails until it is one or the other.
 */
type Tree = { [key: string]: string | Tree };
const flat = (tree: Tree, path = ''): Record<string, string> =>
  Object.fromEntries(Object.entries(tree).flatMap(([key, value]) => (typeof value === 'string' ? [[path + key, value]] : Object.entries(flat(value, `${path}${key}.`)))));

const ISRAELI = /\bVAT\b|tax invoice|Tax Authority|allocation|withh|dealer|Israel|shekel|tax ID/i;

const NEVER_MET: Record<string, readonly string[]> = {
  'needs CLEARANCE (allocation numbers, the Tax Authority)': [
    'allocationCheck', 'billing.pilotEnd', 'copies.complete', 'copies.lackOf', 'billing.gate.starterLimits', 'documentsDue.heldN', 'expenses.allocation', 'expenses.vatRisk', 'expenses.move.field.allocationNumber', 'getStarted.steps.tax_authority',
    'invoicing.taxAuthority', 'invoicing.steps.taxAuthority', 'invoicing.intro.allocationTitle', 'issue.allocation', 'issue.refusals.ALLOCATION_', 'issue.refusals.TAX_AUTHORITY_',
    'issue.refusals.actions.connect', 'malafat.item.taxAuthority', 'nav.create.allocation_check', 'plan.starter.taxAuthority', 'securityAlert.tax_authority_', 'special.allocation', 'support.cat.tax_authority', 'tips.taxAuthority',
    'twoFactor.requiredNote',
  ],
  'needs WITHHOLDING': ['businessPage.withholding', 'withholding.'],
  'needs VAT_PERIODS, or a period the server sends only with it': ['listFilters.presets.vatPeriod', 'receipts.library.preset.vat', 'vat.', 'vatSummary.', 'waiting.filter.vat', 'waiting.source.vat_period'],
  'needs STATUTORY_FILE, VAT_DETAILED_REPORT or ACCOUNTING_EXPORT': ['invoicing.uniformFile', 'ledgerBooks.', 'sharing.download.vat'],
  'needs REGISTRATION_NUMBERS': ['invoicing.details.dealer', 'malafat.item.', 'taxIdentity.'],
  'a document type or a treatment only Israel’s rules offer': [
    'client.documents.due.PAYMENT_REQUEST_FIRST', 'documentsDue.kinds.TAX_INVOICE_RECEIPT', 'invoicing.docTypes.TAX_INVOICE_RECEIPT', 'issue.ask.hint.PAYMENT_REQUEST_FIRST', 'issue.fx.israel', 'issue.fx.shekelEquivalent', 'issue.fx.treatment',
    'issue.fx.vatExport', 'issue.fx.vatStandard', 'issue.offer.TAX_INVOICE_RECEIPT', 'issue.paymentRequest', 'issue.refusals.CURRENCY', 'issue.refusals.EXEMPT_DEALER_TAX_INVOICE', 'issue.refusals.REQUEST_SETTLED',
    'issue.refusals.ZERO_RATED_NEEDS_FOREIGN_CUSTOMER', 'issue.types.TAX_INVOICE_RECEIPT', 'ledger.due.TAX_INVOICE_RECEIPT', 'settle.issue.TAX_INVOICE_RECEIPT',
  ],
  'an accountant’s own pages, over many clients': ['clientBooks.', 'desk.', 'fees.', 'msg.'],
  'our own prices and staff pages, or the address form before a country is confirmed': ['billing.plan.vat', 'billing.plans.plusVat', 'billing.subscribe.', 'billing.vat.line', 'billingAddress.brings', 'operator.', 'signup.plans.vat'],
};

const core = flat(coreEn as Tree);
const prefixes = Object.values(NEVER_MET).flat().map((prefix) => `hosted.${prefix}`);
const israeli = Object.entries(flat(en as Tree)).filter(([, text]) => ISRAELI.test(text.replace(/\{\w+\}/g, ''))).map(([key]) => key);

describe('the words of a business outside Israel’s rules', () => {
  it('every Israeli term is replaced, or never met', () => {
    expect(israeli.filter((key) => !(key in core) && !prefixes.some((prefix) => key.startsWith(prefix)))).toEqual([]);
  });

  it('names no exception that is no longer needed', () => {
    expect(prefixes.filter((prefix) => !israeli.some((key) => key.startsWith(prefix) && !(key in core)))).toEqual([]);
  });

  it('the overlay itself has none of them, in any language', () => {
    const found = (tree: Tree, terms: RegExp) => Object.entries(flat(tree)).filter(([, text]) => terms.test(text.replace(/\{\w+\}/g, '')));
    expect(found(coreEn as Tree, ISRAELI)).toEqual([]);
    expect(found(coreAr as Tree, /القيمة المضافة|ضريبية|مشتغل|سلطة الضرائب/)).toEqual([]);
    expect(found(coreHe as Tree, /מע״מ|חשבונית מס|חשבוניות מס|עוסק|ח\.פ|רשות המ/)).toEqual([]);
  });
});
