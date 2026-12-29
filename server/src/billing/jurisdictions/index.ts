import { IL_BILLING_TAX } from './il/index.js';
import type { BillingTaxLayer } from './layer.js';

export type { BillingTaxLayer } from './layer.js';

/**
 * MUT-2740 (ADR-809): the one door to the countries' taxes on our own price. Core names no country and no rate: it asks
 * `BillingTaxes`. A new country is its folder, a line here and its code in BILLING_TAX_JURISDICTIONS.
 */
export const BILLING_TAX_LAYERS: readonly BillingTaxLayer[] = [IL_BILLING_TAX];

const COUNTRY_CODE = /^[A-Z]{2}$/;

export interface BillingTaxes {
  /** The tax a new charge to this country gets now; null when there is none, or it is switched off. */
  live(country: string | null): BillingTaxLayer | null;
  /** Every tax switched on. */
  list(): readonly BillingTaxLayer[];
  /** The country's layer, on or off: for what was already sold or charged with it. Never decides a new charge. */
  known(country: string | null): BillingTaxLayer | null;
}

/** BILLING_TAX_JURISDICTIONS as codes: upper-cased, trimmed, de-duplicated; empty is none. Throws, naming what is wrong. */
export function parseBillingTaxJurisdictions(raw: string, layers: readonly BillingTaxLayer[] = BILLING_TAX_LAYERS): string[] {
  if (raw.trim() === '') return [];
  const codes = [...new Set(raw.split(',').map((part) => part.trim().toUpperCase()))];
  if (codes.some((code) => !COUNTRY_CODE.test(code))) throw new Error('must be a comma list of two-letter country codes, e.g. IL, or empty for none');
  const missing = codes.filter((code) => !layers.some((layer) => layer.country === code));
  if (missing.length > 0) throw new Error(`no billing tax layer for ${missing.join(', ')} (server/src/billing/jurisdictions)`);
  return codes;
}

/**
 * Which country taxes are live: the only answer to that question. The codes come from the setting today; an operator's
 * switch (MUT-2741) or the jurisdiction table (BAR-219) would supply them here, and nothing else would change.
 */
export function billingTaxes(codes: readonly string[], layers: readonly BillingTaxLayer[] = BILLING_TAX_LAYERS): BillingTaxes {
  const known = new Map(layers.map((layer) => [layer.country, layer]));
  const on = codes.map((code) => {
    const layer = known.get(code);
    if (!layer) throw new Error(`no billing tax layer for ${code}`);
    return layer;
  });
  return {
    live: (country) => on.find((layer) => layer.country === country) ?? null,
    list: () => on,
    known: (country) => (country === null ? null : (known.get(country) ?? null)),
  };
}

/** No country's tax is on: what the server runs with until the setting names one. */
export const NO_BILLING_TAXES: BillingTaxes = billingTaxes([]);

/** What of a provider's tax rate tells whose it is. */
export interface ProviderTaxRate {
  active: boolean;
  inclusive: boolean;
  country: string | null;
  percentage: number;
  metadata: Readonly<Record<string, string>> | null;
}

/** Whether a provider's rate is this layer's: on top of the price, at the layer's percent, and made by our script. */
export function isRateOf(layer: BillingTaxLayer, rate: ProviderTaxRate): boolean {
  return rate.active && !rate.inclusive && rate.country === layer.country && rate.percentage === layer.percent && rate.metadata?.[layer.providerRate.metadataKey] === layer.country;
}
