import type { IsoDate } from '../dates.js';
import { billOutstanding, daysOverdue } from './state.js';

/**
 * MUT-308 (firm-books §8.3, AC2): what a firm owes, per currency, aged by days past due. Never summed across currencies
 * (ADR-004). Pure: the route hands it the profile's open bills and its today.
 */
export interface AgingBill {
  currency: string;
  dueDate: IsoDate;
  grossMinor: bigint;
  paidMinor: bigint;
  /** MUT-1800: absent reads 0. */
  creditedMinor?: bigint;
  status: 'OPEN' | 'SETTLED';
}

export interface PayablesAging {
  notDueMinor: bigint;
  days1To30Minor: bigint;
  days31To60Minor: bigint;
  days60PlusMinor: bigint;
}

export interface PayablesCurrency {
  currency: string;
  outstandingMinor: bigint;
  overdueMinor: bigint;
  openBills: number;
  overdueBills: number;
  aging: PayablesAging;
}

const OVERDUE_30 = 30;
const OVERDUE_60 = 60;

export function payablesSummary(bills: readonly AgingBill[], asOf: IsoDate): PayablesCurrency[] {
  const blocks = new Map<string, PayablesCurrency>();
  for (const bill of bills) {
    const outstanding = billOutstanding(bill);
    if (bill.status !== 'OPEN' || outstanding <= 0n) continue;
    const block = blocks.get(bill.currency) ?? emptyBlock(bill.currency);
    const days = daysOverdue(bill, asOf);
    block.outstandingMinor += outstanding;
    block.openBills += 1;
    if (days > 0) {
      block.overdueMinor += outstanding;
      block.overdueBills += 1;
    }
    const bucket: keyof PayablesAging = days === 0 ? 'notDueMinor' : days <= OVERDUE_30 ? 'days1To30Minor' : days <= OVERDUE_60 ? 'days31To60Minor' : 'days60PlusMinor';
    block.aging[bucket] += outstanding;
    blocks.set(bill.currency, block);
  }
  return [...blocks.values()].sort((a, b) => (a.currency < b.currency ? -1 : a.currency > b.currency ? 1 : 0));
}

function emptyBlock(currency: string): PayablesCurrency {
  return { currency, outstandingMinor: 0n, overdueMinor: 0n, openBills: 0, overdueBills: 0, aging: { notDueMinor: 0n, days1To30Minor: 0n, days31To60Minor: 0n, days60PlusMinor: 0n } };
}
