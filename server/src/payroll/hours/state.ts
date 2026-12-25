import type { IsoDate } from '../../dates.js';
import type { PartnerEventType } from '../../repositories/ports.js';

/**
 * MUT-2431 (ADR-780 d6): where a filed month stands, worked out from the payslip and the expense that proves it was paid
 * (ADR-628), never set by hand. Pure. The app is told by comparing this with what it was last told.
 */
export type HoursState = 'hours_filed' | 'payslip_filed' | 'paid';
export const HOURS_STATES = ['hours_filed', 'payslip_filed', 'paid'] as const satisfies readonly HoursState[];

/** The payslip that counts and the day it was paid: these two decide the state. */
export interface HoursStanding {
  payslipId: string | null;
  paidOn: IsoDate | null;
}

/** What the scan says of the live payslip's file; `failed` covers infected, unreadable and gone. */
export type PayslipScan = 'passed' | 'pending' | 'failed';

/**
 * The payslip that counts: the live one once its file passed the scan. While the scan of a replacement is still running
 * the one before it goes on counting, so replacing a payslip never reads as going back. `paidOn` is the live payslip's
 * expense's, which a replacement inherits (ADR-628 d3).
 */
export function standingOf(live: { id: string; scan: PayslipScan; paidOn: IsoDate | null } | null, announcedPayslipId: string | null): HoursStanding {
  const payslipId = live?.scan === 'passed' ? live.id : live?.scan === 'pending' ? announcedPayslipId : null;
  return { payslipId, paidOn: payslipId === null ? null : live!.paidOn };
}

export function stateOf(standing: HoursStanding): HoursState {
  if (standing.payslipId === null) return 'hours_filed';
  return standing.paidOn === null ? 'payslip_filed' : 'paid';
}

export type HoursEventType = Extract<PartnerEventType, `payroll.${string}`>;

/** The one event a change makes; null when nothing changed. */
export function eventOf(told: HoursStanding, now: HoursStanding): HoursEventType | null {
  const [before, after] = [HOURS_STATES.indexOf(stateOf(told)), HOURS_STATES.indexOf(stateOf(now))];
  if (after < before) return 'payroll.reverted';
  if (after > before) return stateOf(now) === 'paid' ? 'payroll.paid' : 'payroll.payslip_filed';
  if (now.payslipId !== told.payslipId) return 'payroll.payslip_filed';
  // Paid on another day: the app has a day to correct.
  return now.paidOn !== told.paidOn ? 'payroll.paid' : null;
}
