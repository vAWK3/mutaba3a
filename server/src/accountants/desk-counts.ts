import type { CountryRules } from '../jurisdictions/index.js';
import type { VatTreatment } from '../vat.js';

/**
 * MUT-762 (desk v2): the one place "can't claim" is decided for the desk's Receipts column. It is the expense flag's own rule
 * (`allocationNumberMissing`, ADR-246: the pack's `allocationNumberRequired` and no number), never a second copy of the thresholds.
 * Both stores feed it the candidate expenses of a profile.
 */
export interface DeskExpenseFacts {
  currency: string;
  occurredOn: string;
  vatTreatment: VatTreatment | null;
  netMinor: bigint | null;
  vatMinor: bigint | null;
  allocationNumber: string | null;
}

/** How many of a profile's receipted expenses need an allocation number and have none. Zero for a profile without firm features. */
export function cantClaimCount(expenses: readonly DeskExpenseFacts[], firm: boolean, rules: Pick<CountryRules, 'expense'>): number {
  if (!firm) return 0;
  const { allocationNumberRequired } = rules.expense;
  return expenses.filter((e) => !e.allocationNumber && allocationNumberRequired({ ...e, firm })).length;
}

/**
 * The smallest net (agorot) that ever needs a number, so a store can leave out the rest in SQL: the pack's lowest threshold
 * (ADR-246 D4: ₪5,000). Only an optimisation; `cantClaimCount` is what decides.
 */
export const DESK_MIN_CANDIDATE_NET_MINOR = 500_000n;
