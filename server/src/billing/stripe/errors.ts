/** The Stripe gateway's error types, apart from the SDK so code the local (signed-out) app reaches never pulls it in (MUT-1870). */

export class InvalidStripeSignature extends Error {
  constructor() {
    super('Invalid Stripe-Signature');
    this.name = 'InvalidStripeSignature';
  }
}

/**
 * Every SDK failure, reduced to what is safe to log (AC5): never the SDK's error object, which carries the request.
 * `transient`: a retry may succeed (network, timeout, rate limit, Stripe 5xx), so the webhook answers 500.
 */
export class StripeGatewayError extends Error {
  readonly code: string | null;
  readonly type: string;
  readonly requestId: string | null;
  readonly transient: boolean;
  /** The request parameter Stripe blamed (`customer` on a deleted customer), when it named one. */
  readonly param: string | null;

  constructor(fields: { code: string | null; type: string; requestId: string | null; transient: boolean; param?: string | null }) {
    super(`Stripe ${fields.type}${fields.code ? ` (${fields.code})` : ''}`);
    this.name = 'StripeGatewayError';
    this.code = fields.code;
    this.type = fields.type;
    this.requestId = fields.requestId;
    this.transient = fields.transient;
    this.param = fields.param ?? null;
  }
}
