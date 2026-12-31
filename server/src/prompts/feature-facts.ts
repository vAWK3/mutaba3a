import { missingReceiptsOf } from '../reminders/missing.js';
import { daysBetween, todayIn, type IsoDate } from '../dates.js';
import type { Ladder, LadderFacts, UsedFeature } from '../moments/ladder.js';
import { ownedProfilesOf } from '../personal-profile.js';
import { visibilityUserOf, visibleOnly } from '../profile-visibility.js';
import { currentPeriod, recordsDueDate } from '../reminders/periods.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { effectiveKind } from '../routes/vat-periods.js';
import { vatPackFor } from '../vat-periods/pack.js';
import { BANK_TEXTS_WINDOW_DAYS, type FeatureLadder } from './feature-catalog.js';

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

/** Counts only, over the profiles the person owns and shows (MUT-2122: not a hidden Personal): nothing here carries an amount, a name or a vendor. */
export async function featureCountsOf(store: LedgerStore, userId: string, now: Date): Promise<{ missingReceipts: number; handEntered: number; sharedIn: number; businessProfiles: number }> {
  const owned = visibleOnly(await visibilityUserOf(store, userId), await ownedProfilesOf(store, userId), (o) => o);
  const [missing, entries] = await Promise.all([
    Promise.all(
      owned.map(async (organization) => {
        const bounds = await currentPeriodBounds(store, organization, todayIn(organization.timezone, now));
        const [counts] = await store.reminders.periodCounts(organization.id, [bounds]);
        return missingReceiptsOf(counts);
      }),
    ),
    store.reminders.expenseEntryCounts(
      userId,
      owned.map((o) => o.id),
      new Date(now.getTime() - BANK_TEXTS_WINDOW_DAYS * DAY_MS),
    ),
  ]);
  return { missingReceipts: missing.reduce((a, b) => a + b, 0), handEntered: entries.byHand, sharedIn: entries.shared, businessProfiles: owned.filter((o) => o.profileType === 'BUSINESS').length };
}

/** Days to the nearest records-due date of the current VAT period over the owned business profiles; null with none. */
async function vatPeriodDueInDays(store: Pick<LedgerStore, 'vatPeriods'>, owned: readonly Organization[], now: Date): Promise<number | null> {
  const business = owned.filter((o) => o.profileType !== 'PERSONAL');
  if (business.length === 0) return null;
  const views = await store.vatPeriods.viewsOf(business.map((o) => o.id));
  let nearest: number | null = null;
  for (const organization of business) {
    const view = views.get(organization.id);
    const kind = view ? effectiveKind(view) : 'NONE';
    if (!view || kind === 'NONE') continue;
    const today = todayIn(organization.timezone, now);
    const period = currentPeriod(kind, today, vatPackFor(view.country).vat.periods.latestEnded);
    const due = period ? recordsDueDate(period, view.recordsDueDay) : null;
    if (due === null) continue;
    const days = daysBetween(today, due);
    if (days >= 0 && (nearest === null || days < nearest)) nearest = days;
  }
  return nearest;
}

/**
 * MUT-1229: the ladder's facts and what the person already uses (`moments/ladder.ts`), counts only, over the profiles they
 * own. `periodReviewedOnPhone` (the phone's own report) counts as one closed period: it is the phone's word for the same step.
 */
export async function ladderOf(store: LedgerStore, userId: string, now: Date, input: { rungs: Ladder; periodReviewedOnPhone: boolean }): Promise<FeatureLadder> {
  const owned = await ownedProfilesOf(store, userId);
  const ids = owned.map((o) => o.id);
  const [entries, usage, dueInDays] = await Promise.all([store.reminders.expenseEntryCounts(userId, ids, new Date(0)), store.reminders.ladderUsage(userId, ids), vatPeriodDueInDays(store, owned, now)]);
  const facts: LadderFacts = {
    entries: entries.byHand,
    phoneEntries: usage.phoneEntries,
    periodsClosed: Math.max(usage.periodsClosed, input.periodReviewedOnPhone ? 1 : 0),
    vatPeriodDueInDays: dueInDays,
  };
  const used = new Set<UsedFeature>();
  if (usage.scanReceipts > 0) used.add('scan');
  if (entries.shared > 0) used.add('bankTexts');
  if (usage.portalSessions > 0) used.add('portal');
  if (usage.accountantGrants > 0) used.add('accountantAccess');
  if (usage.widgetEntries > 0) used.add('widgets');
  if (usage.malafatLinks > 0) used.add('malafat');
  if (usage.coOwners > 0) used.add('coOwners');
  if (usage.taxAuthorityConnections > 0) used.add('taxAuthority');
  if (usage.agentGrants > 0) used.add('claude');
  if (usage.issuedDocuments > 0) used.add('invoicing');
  if (usage.emailReceipts > 0) used.add('emailReceipts');
  if (usage.clients > 0) used.add('clients');
  if (usage.payments > 0) used.add('payments');
  if (usage.bills > 0) used.add('bills');
  if (usage.conversions > 0) used.add('conversions');
  return { rungs: input.rungs, facts, used };
}
