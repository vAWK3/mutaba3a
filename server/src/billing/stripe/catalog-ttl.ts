/** Catalog cache lifetimes, apart from the SDK so code the local (signed-out) app reaches never pulls it in (MUT-1870). */
/** A price changed in the dashboard shows within ten minutes, or at once on a new revision. */
export const CATALOG_TTL_MS = 10 * 60 * 1000;
/** A failed lookup answers again for a minute: a person polling during a Stripe outage must not pile calls up. */
export const CATALOG_FAILURE_TTL_MS = 60 * 1000;
