import { BILLING_TAX_LAYERS, billingTaxes, type BillingTaxLayer } from '../index.js';

/** A made-up second country (ZZ is no country's ISO code): proves a country needs no change in core. */
export const ZZ_TAX: BillingTaxLayer = {
  country: 'ZZ',
  percent: 7.5,
  name: 'GST',
  providerRate: { metadataKey: 'mtb3a_gst', taxType: 'gst', description: 'Zedland GST' },
};
export const WITH_ZZ = [...BILLING_TAX_LAYERS, ZZ_TAX];
export const IL_ON = billingTaxes(['IL']);
export const ZZ_ON = billingTaxes(['ZZ'], WITH_ZZ);
export const BOTH_ON = billingTaxes(['IL', 'ZZ'], WITH_ZZ);
