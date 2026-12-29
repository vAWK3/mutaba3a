import type { BillingTaxLayer } from '../layer.js';

/**
 * Israel's VAT on our price (MUT-702 Part B, MUT-750). Stripe Tax has no Israel registration (its API refuses
 * `country_options[il]`), so it is a rate of our own that `npm run billing:plans` makes in Stripe.
 */
export const IL_BILLING_TAX: BillingTaxLayer = {
  country: 'IL',
  percent: 18,
  name: 'VAT',
  providerRate: { metadataKey: 'mtb3a_vat', taxType: 'vat', description: 'Israel VAT · ضريبة القيمة المضافة' },
};
