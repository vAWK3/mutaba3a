/**
 * MUT-2740 (ADR-809): one country's tax on OUR OWN price (what MTB3A charges for its plans), never the VAT a customer
 * charges on their documents (that is `server/src/jurisdictions/**`). Plain data, in the shape of the tax part of a
 * jurisdiction row (BAR-219), so that table can supply it later.
 */
export interface BillingTaxLayer {
  /** ISO 3166-1 alpha-2, the bill-to country. */
  readonly country: string;
  /** Added on top of the list price. */
  readonly percent: number;
  /** What the invoice line calls it. */
  readonly name: string;
  /** How the payment provider's own rate for this tax is made and found again. */
  readonly providerRate: {
    /** Metadata key whose value is the country: tells our rate from one made by hand. */
    readonly metadataKey: string;
    readonly taxType: 'vat' | 'gst' | 'sales_tax';
    readonly description: string;
  };
}
