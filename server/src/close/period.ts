import { addMonths, monthOf, type IsoDate, type IsoMonth } from '../dates.js';
import type { AuditEventInput, FirmAudit } from '../repositories/ports.js';
import { teamFeaturesOn } from '../firm.js';
import { profileTypeOf } from '../personal-profile.js';

/**
 * MUT-312 (firm-books §9, D2, O2, O6; ADR-099 amendment "close"): a profile's month close (a firm's, or a business an accountant serves).
 *
 * `Organization.closedThroughMonth` is one watermark: every month up to and including it is closed. A closed month
 * refuses every expense create, change (old and new date), delete, approval decision, receipt approve, inbox filing
 * and move; MUT-800: and every bill create, change (old and new issue date), delete, payment (paid-on date) and
 * reversal (the payment's own date: reopen the month first, D2). MUT-1452 (overrides D11): and every Owed or Received
 * create, change (old and new date), delete and reversal, every credit, write-off and refund dated in it, and a cheque
 * bounced or un-bounced on a day in it. Paying an Owed from an earlier month today is allowed: the money's date is today.
 * MUT-2531: and every withdrawal (Pay yourself) recorded, changed (old and new date) or undone. Conversions are not locked. Fixing a
 * closed month means reopening it (D2: no correction by negative entries).
 *
 * The check runs inside each store's write (behind the port): Postgres reads the watermark under `FOR SHARE` on the
 * organization row, and close and reopen UPDATE that row, so a write racing a close lands before it or is refused,
 * never after.
 */

/** Thrown by a store write that touches a closed month; the API answers 409 PERIOD_CLOSED. */
export class PeriodClosed extends Error {
  constructor(
    readonly month: IsoMonth,
    readonly closedThrough: IsoMonth,
  ) {
    super(`${month} is closed (closed through ${closedThrough})`);
    this.name = 'PeriodClosed';
  }
}

/** The first of `dates` whose month is closed under `closedThrough`, as a month, or null when every one is open. */
export function closedMonthAmong(closedThrough: string | null | undefined, dates: ReadonlyArray<IsoDate | null | undefined>): IsoMonth | null {
  if (!closedThrough) return null;
  for (const date of dates) {
    if (!date) continue;
    const month = monthOf(date);
    if (month <= closedThrough) return month;
  }
  return null;
}

/** Throws PeriodClosed when any of `dates` falls in a closed month. */
export function assertOpenPeriod(closedThrough: string | null | undefined, dates: ReadonlyArray<IsoDate | null | undefined>): void {
  const month = closedMonthAmong(closedThrough, dates);
  if (month) throw new PeriodClosed(month, closedThrough as IsoMonth);
}

/** MUT-1452: which profiles have a month close: a team, one an accountant serves, or one already closed (so it can reopen). */
export function closeAvailable(organization: Parameters<typeof teamFeaturesOn>[0] & { closedThroughMonth?: string | null }, accountantServed: boolean): boolean {
  return teamFeaturesOn(organization) || Boolean(organization.closedThroughMonth) || (accountantServed && profileTypeOf({ ...organization, profileType: organization.profileType ?? null }) === 'BUSINESS');
}

/** Whether a write on this organization must read the watermark under the row lock: any profile that can be closed. */
export function periodLockApplies(organization: Parameters<typeof closeAvailable>[0] & { accountantServed?: boolean }): boolean {
  return closeAvailable(organization, organization.accountantServed ?? false);
}

/**
 * §9.1: the month a close may take next. Once a month has been closed, only the one after it; before the first close,
 * any month up to the last one that has ended (the owner may start earlier, once). Never a month that hasn't ended.
 */
export function closableMonth(closedThrough: string | null | undefined, today: IsoDate): { next: IsoMonth | null; lastEnded: IsoMonth } {
  const lastEnded = addMonths(monthOf(today), -1);
  if (!closedThrough) return { next: lastEnded, lastEnded };
  const next = addMonths(closedThrough as IsoMonth, 1);
  return { next: next <= lastEnded ? next : null, lastEnded };
}

/** Why a close of `month` is refused before the store is asked, or null. */
export function closeRefusal(closedThrough: string | null | undefined, month: IsoMonth, today: IsoDate): 'NOT_ENDED' | 'NOT_NEXT' | null {
  const { lastEnded } = closableMonth(closedThrough, today);
  if (month > lastEnded) return 'NOT_ENDED';
  if (closedThrough && month !== addMonths(closedThrough as IsoMonth, 1)) return 'NOT_NEXT';
  return null;
}

/** The watermark after reopening `month` (only the latest closed month reopens): the month before it. */
export function watermarkAfterReopen(month: IsoMonth): IsoMonth {
  return addMonths(month, -1);
}

export type CloseAuditAction = 'period.closed' | 'period.reopened';

/** DR10: how many waiting expenses a refused close names (the Close tab lists them). */
export const CLOSE_PENDING_IDS = 50;

/** A close's or a reopen's audit row, by the person who acted; `metadata` carries the month (and a reopen's reason). */
export function closeAuditRow(organizationId: string, action: CloseAuditAction, audit: FirmAudit, metadata: { month: string; reason?: string }): AuditEventInput {
  return { organizationId, actorType: 'USER', actorId: audit.actorId, action, entityType: 'organization', entityId: organizationId, metadata, requestId: audit.requestId };
}

/** Whether a date (YYYY-MM-DD) is in the months `closedThrough` closes. */
export function isClosedDate(closedThrough: string | null | undefined, date: IsoDate): boolean {
  return Boolean(closedThrough) && monthOf(date) <= (closedThrough as string);
}
