import { ApiError, apiErrorReason } from '../../api/client';
import { sellablePlanOf, type SellablePlan } from '../../data/planUsage';

export type BudgetFailure = { kind: 'message'; key: string } | { kind: 'limit'; limit: 'budgetLines' | 'budgetYears'; cap: number; nextPlan: SellablePlan | null; canUpgrade: boolean };

const KEYS: Record<string, string> = { BUDGET_LINE_EXISTS: 'exists', VERSION_MISMATCH: 'changed', BUDGET_EXISTS: 'changed', BUDGET_CURRENCY_LOCKED: 'currencyLocked', TRANSFER_PROFILE_NOT_OWNED: 'notYours' };

/** Why a budget write was refused, in the page's words; a plan's limit carries what the upgrade needs. */
export function budgetFailure(error: unknown): BudgetFailure {
  if (error instanceof ApiError && error.code === 'PLAN_LIMIT') {
    const d = error.details as { limit?: string; cap?: number; nextPlan?: string | null; canUpgrade?: boolean } | undefined;
    if (d?.limit === 'budgetLines' || d?.limit === 'budgetYears') return { kind: 'limit', limit: d.limit, cap: d.cap ?? 0, nextPlan: sellablePlanOf(d.nextPlan), canUpgrade: d.canUpgrade === true };
  }
  return { kind: 'message', key: `hosted.budget.errors.${KEYS[(error instanceof ApiError ? apiErrorReason(error) : undefined) ?? ''] ?? 'failed'}` };
}
