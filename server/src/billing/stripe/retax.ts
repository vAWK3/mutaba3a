import { taxRatesFor } from '../checkout.js';
import type { BillingTaxes, BillingTaxLayer } from '../jurisdictions/index.js';
import type { PlanGateway } from './plan-gateway.js';
import { sameRates } from './schedule-phases.js';

/**
 * MUT-750 (ADR-290, amends ADR-288 d4), MUT-2740 (ADR-809): the tax follows the billing address. A plan subscription
 * carries a country's own rate where that tax is live and no tax elsewhere, so an address that moves after Checkout
 * (the Customer Portal) must re-tax the item from the next invoice. The sync calls this on `customer.updated`.
 */
export interface TaxFollowsAddress {
  /**
   * Whether a move between two countries can change the tax. Leaving a country with a layer always can, on or off: an
   * item sold while it was on still carries its rate. Going to one only when it is on. Switching a tax on or off is not a move.
   */
  concerns(from: string | null, to: string | null): boolean;
  /** `changed`: Stripe was asked to re-tax; `unchanged`: the item, and its schedule if it has one, already matched. Throws StripeGatewayError. */
  retax(input: { subscriptionId: string; country: string | null }): Promise<'changed' | 'unchanged'>;
}

/** The country's tax is live but Stripe has no rate for it: the subscription can't be taxed correctly there. */
export class TaxRateMissing extends Error {
  constructor(country: string) {
    super(`No tax rate in Stripe for ${country}; run npm run billing:plans`);
    this.name = 'TaxRateMissing';
  }
}

export interface TaxFollowsAddressOptions {
  plan: Pick<PlanGateway, 'planOf' | 'retax'>;
  taxes: BillingTaxes;
  /** Stripe's rate for a country's tax, or null when it has none. */
  taxRateId(layer: BillingTaxLayer): Promise<string | null>;
}

export function createTaxFollowsAddress(options: TaxFollowsAddressOptions): TaxFollowsAddress {
  return {
    concerns: (from, to) => from !== to && (options.taxes.known(from) !== null || options.taxes.live(to) !== null),
    async retax({ subscriptionId, country }) {
      const layer = options.taxes.live(country);
      const tax = taxRatesFor(layer && { layer, rateId: await options.taxRateId(layer) });
      if (!tax) throw new TaxRateMissing(country ?? 'no country');
      const live = await options.plan.planOf(subscriptionId);
      const itemIsRight = !live.automaticTax && sameRates(live.taxRateIds, tax.taxRates);
      // A schedule's later parts may still carry the old rate when the item doesn't, so it is looked at (MUT-2750).
      if (itemIsRight && !live.scheduleId) return 'unchanged';
      return options.plan.retax({ subscriptionId, itemId: live.itemId, country, scheduleId: live.scheduleId, itemIsRight, ...tax });
    },
  };
}
