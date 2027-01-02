import type Stripe from 'stripe';

/**
 * Changing the tax rates of a subscription that has a schedule (a lower plan waiting for its day, a founder price).
 * Stripe replaces a schedule's phases whole, so each is sent back as it was given with only its rates different, and one
 * that can't be is refused. MUT-2740 wrote it for `billing:tax-remove`; MUT-2750 uses it for an address that moves.
 */
export class PhaseWouldLose extends Error {
  constructor(readonly field: string) {
    super(`its schedule has ${field}, which would be lost`);
    this.name = 'PhaseWouldLose';
  }
}

export type RateRef = string | Stripe.TaxRate;
type Phase = Stripe.SubscriptionSchedule.Phase;

export const idOf = (ref: string | { id: string }): string => (typeof ref === 'string' ? ref : ref.id);

/** The parts of a schedule that still count: the one running now and those after it. */
export const phasesLeft = (schedule: Stripe.SubscriptionSchedule): Phase[] => schedule.phases.filter((p) => schedule.current_phase === null || p.start_date >= schedule.current_phase.start_date);

const isEmpty = (v: unknown): boolean => v === null || v === undefined || v === '' || v === false || (typeof v === 'object' && Object.values(v).every(isEmpty));
const PHASE_KEPT: ReadonlySet<string> = new Set(['items', 'start_date', 'end_date', 'currency', 'proration_behavior', 'automatic_tax', 'discounts', 'metadata', 'collection_method', 'default_payment_method', 'description', 'billing_cycle_anchor', 'trial_end']);
const ITEM_KEPT: ReadonlySet<string> = new Set(['price', 'plan', 'quantity', 'metadata', 'tax_rates']);
function onlyKnown(part: object, known: ReadonlySet<string>): void {
  for (const [key, value] of Object.entries(part)) {
    const ownIssuer = key === 'invoice_settings' && isEmpty({ ...(value as object | null), issuer: null }) && ((value as Stripe.SubscriptionSchedule.Phase.InvoiceSettings | null)?.issuer?.type ?? 'self') === 'self';
    if (!known.has(key) && !isEmpty(value) && !ownIssuer) throw new PhaseWouldLose(key);
  }
}

export const sameRates = (a: readonly string[], b: readonly string[]): boolean => a.length === b.length && [...a].sort().every((id, i) => id === [...b].sort()[i]);
/** Everything left of the schedule has exactly these rates and no automatic tax, its own or what it takes from the schedule's defaults. */
export const scheduleHas = (schedule: Stripe.SubscriptionSchedule, rates: readonly string[]): boolean =>
  phasesLeft(schedule).every(
    (phase) => !(phase.automatic_tax ?? schedule.default_settings?.automatic_tax)?.enabled && !phase.default_tax_rates?.length && phase.items.every((item) => sameRates((item.tax_rates ?? []).map(idOf), rates)),
  );

/** The phase as Stripe gave it, each item with the rates `ratesOf` answers for it. None clears them. */
export function phaseWithRates(phase: Phase, ratesOf: (rates: readonly RateRef[]) => readonly string[], automaticTax?: boolean): Stripe.SubscriptionScheduleUpdateParams.Phase {
  onlyKnown(phase, PHASE_KEPT);
  return {
    items: phase.items.map((item) => {
      onlyKnown(item, ITEM_KEPT);
      const rates = ratesOf(item.tax_rates ?? []);
      return { price: idOf(item.price), ...(item.quantity !== undefined ? { quantity: item.quantity } : {}), ...(isEmpty(item.metadata) ? {} : { metadata: item.metadata! }), tax_rates: rates.length > 0 ? [...rates] : '' };
    }),
    start_date: phase.start_date,
    end_date: phase.end_date,
    proration_behavior: phase.proration_behavior,
    ...(automaticTax !== undefined ? { automatic_tax: { enabled: automaticTax } } : phase.automatic_tax ? { automatic_tax: { enabled: phase.automatic_tax.enabled } } : {}),
    ...(phase.discounts.length > 0 ? { discounts: phase.discounts.map((d) => (d.discount ? { discount: idOf(d.discount) } : d.coupon ? { coupon: idOf(d.coupon) } : { promotion_code: idOf(d.promotion_code!) })) } : {}),
    ...(isEmpty(phase.metadata) ? {} : { metadata: phase.metadata! }),
    ...(phase.collection_method ? { collection_method: phase.collection_method } : {}),
    ...(phase.default_payment_method ? { default_payment_method: idOf(phase.default_payment_method) } : {}),
    ...(phase.description ? { description: phase.description } : {}),
    ...(phase.billing_cycle_anchor ? { billing_cycle_anchor: phase.billing_cycle_anchor } : {}),
    ...(phase.trial_end ? { trial_end: phase.trial_end } : {}),
  };
}
