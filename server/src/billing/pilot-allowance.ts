import { limitsPlanOf } from '../usage/caps.js';
import type { UsagePlan } from '../usage/kinds.js';
import type { LedgerStore } from '../repositories/ports.js';
import type { LimitsTable } from './plan-limits.js';
import { limitsOf } from './plan-limits-store.js';

/**
 * MUT-1275: the limits one payer is measured against. A live pilot grant may carry a monthly document allowance; the
 * payer's cap is then the greater of the plan's and the allowance. Every other limit, and the public plans, stay as they are.
 */
export function liftDocuments(table: LimitsTable, plan: UsagePlan, allowance: number | null): LimitsTable {
  const limited = limitsPlanOf(plan);
  if (allowance === null || !Object.hasOwn(table, limited)) return table;
  const key = limited as keyof LimitsTable;
  return { ...table, [key]: { ...table[key], documentsPerMonth: Math.max(table[key].documentsPerMonth, allowance) } };
}

export async function payerLimitsOf(store: Pick<LedgerStore, 'billing' | 'planLimits'>, payerUserId: string | null, plan: UsagePlan, now: Date): Promise<LimitsTable> {
  const [table, allowance] = await Promise.all([limitsOf(store, now), payerUserId ? store.billing.pilotDocumentsAllowanceOf(payerUserId, now) : null]);
  return liftDocuments(table, plan, allowance);
}
