import { ApiError } from '../errors.js';
import { REGULAR_ITEM_ENDPOINTS, YEAR_OUTLOOK_ENDPOINTS } from '../regular-items/access.js';

/**
 * MUT-2456 (ADR-750 d6): goals belong to a person, so these routes name no profile: they act on the caller's own You.
 * Everyone else (a co-owner, staff, an accountant, an API key, an agent, Malafat acting as the person) finds nothing: 404.
 */
export const SAVINGS_GOAL_ENDPOINTS: ReadonlySet<string> = new Set([
  'GET /v1/savings-goals',
  'POST /v1/savings-goals',
  'GET /v1/savings-goals/:goalId',
  'PATCH /v1/savings-goals/:goalId',
  'DELETE /v1/savings-goals/:goalId',
  'POST /v1/savings-goals/:goalId/entries',
  'DELETE /v1/savings-goals/:goalId/entries/:entryId',
  'POST /v1/savings-goals/:goalId/bought',
  'DELETE /v1/savings-goals/:goalId/bought',
]);

/** authenticate()'s answer for a credential that is not a person's own session: the 404 of a route that isn't there. */
export function savingsGoalRefusal(endpoint: string | null): ApiError | null {
  return endpoint && (SAVINGS_GOAL_ENDPOINTS.has(endpoint) || REGULAR_ITEM_ENDPOINTS.has(endpoint) || YEAR_OUTLOOK_ENDPOINTS.has(endpoint)) ? new ApiError('NOT_FOUND', 'Not found') : null;
}
