/** MUT-2462 (ADR-777): what comes in and goes out regularly, on the caller's own You only, like goals (savings-goals/access.ts). */
export const REGULAR_ITEM_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/regular-items',
  'POST /v1/regular-items',
  'PATCH /v1/regular-items/:itemId',
  'DELETE /v1/regular-items/:itemId',
  'PUT /v1/regular-items/dismissed',
  // MUT-2622 (ADR-796): one month's answer.
  'PUT /v1/regular-items/:itemId/months/:month',
  'DELETE /v1/regular-items/:itemId/months/:month',
]);

/** MUT-2463: the 12 months they make. */
export const YEAR_OUTLOOK_ENDPOINTS: ReadonlySet<string> = new Set(['GET /v1/year-outlook']);
