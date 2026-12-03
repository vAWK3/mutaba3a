import { todayIn, type IsoDate } from '../dates.js';
import { ownedProfilesOf } from '../personal-profile.js';
import { currentPeriod } from '../reminders/periods.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { effectiveKind } from '../routes/vat-periods.js';
import { vatPackFor } from '../vat-periods/pack.js';
import { BANK_TEXTS_WINDOW_DAYS } from './feature-catalog.js';

const DAY_MS = 86_400_000;

/** The bounds of the profile's current period: its VAT/reporting period when it has one, else the calendar month (in the profile's zone). */
export async function currentPeriodBounds(store: Pick<LedgerStore, 'vatPeriods'>, organization: Organization, today: IsoDate): Promise<{ startDate: IsoDate; endDate: IsoDate }> {
  if (organization.profileType !== 'PERSONAL') {
    const view = (await store.vatPeriods.viewsOf([organization.id])).get(organization.id);
    const kind = view ? effectiveKind(view) : 'NONE';
    if (view && kind !== 'NONE') {
      const period = currentPeriod(kind, today, vatPackFor(view.country).vat.periods.latestEnded);
      if (period) return { startDate: period.startDate, endDate: period.endDate };
    }
  }
  const year = Number(today.slice(0, 4));
  const month = Number(today.slice(5, 7));
  const last = new Date(Date.UTC(year, month, 0)).getUTCDate();
  const mm = String(month).padStart(2, '0');
  return { startDate: `${String(year)}-${mm}-01`, endDate: `${String(year)}-${mm}-${String(last).padStart(2, '0')}` };
}

/** Counts only, over the profiles the person owns: nothing here carries an amount, a name or a vendor. */
export async function featureCountsOf(store: LedgerStore, userId: string, now: Date): Promise<{ missingReceipts: number; handEntered: number; sharedIn: number }> {
  const owned = await ownedProfilesOf(store, userId);
  const [missing, entries] = await Promise.all([
    Promise.all(
      owned.map(async (organization) => {
        const bounds = await currentPeriodBounds(store, organization, todayIn(organization.timezone, now));
        const [counts] = await store.reminders.periodCounts(organization.id, [bounds]);
        return counts ? counts.expenses - counts.withReceipt : 0;
      }),
    ),
    store.reminders.expenseEntryCounts(
      userId,
      owned.map((o) => o.id),
      new Date(now.getTime() - BANK_TEXTS_WINDOW_DAYS * DAY_MS),
    ),
  ]);
  return { missingReceipts: missing.reduce((a, b) => a + b, 0), handEntered: entries.byHand, sharedIn: entries.shared };
}
