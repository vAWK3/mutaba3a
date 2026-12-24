import { compareIsoDates, monthOf, type IsoDate } from '../dates.js';
import type { LedgerStore, Organization, OwnWithdrawalRecord } from '../repositories/ports.js';
import { historyEnd, historyStart, type ActivityInput } from '../summaries/activity.js';
import type { MonthFlow } from '../savings-goals/plan.js';

/**
 * MUT-2452 (ADR-750 d5): what a person paid themselves, as income on their You. Asked only by reads of You alone. A read
 * that adds profiles together never calls this: the money is already in the business's income.
 */
type ReceivedRow = ActivityInput['payments'][number];

const asReceived = (w: OwnWithdrawalRecord): ReceivedRow => ({ id: `own-withdrawal:${w.id}`, currency: w.currency, amountMinor: w.amountMinor, receivedOn: w.occurredOn, customerId: null, status: 'POSTED' });

/** The activity summary's window (summaries/profile-figures.ts), and whether there is any before it. Nothing on a business. */
export async function paidToYouIn(store: Pick<LedgerStore, 'ownWithdrawals'>, organization: Pick<Organization, 'personalOwnerUserId'>, from: IsoDate, to: IsoDate): Promise<{ rows: ReceivedRow[]; earlier: boolean }> {
  if (organization.personalOwnerUserId === null) return { rows: [], earlier: false };
  const start = compareIsoDates(from, historyStart(to)) < 0 ? from : historyStart(to);
  const all = await store.ownWithdrawals.listByPerson(organization.personalOwnerUserId, { to: historyEnd(to) });
  const rows = all.filter((w) => w.occurredOn >= start).map(asReceived);
  return { rows, earlier: rows.length < all.length };
}

/** For the goals' month (savings-goals/plan.ts `monthOutlook`): each withdrawal as income in its month. */
export async function paidToYouByMonth(store: Pick<LedgerStore, 'ownWithdrawals'>, personUserId: string, from: IsoDate, to: IsoDate): Promise<MonthFlow[]> {
  return (await store.ownWithdrawals.listByPerson(personUserId, { from, to })).map((w) => ({ month: monthOf(w.occurredOn), currency: w.currency, amountMinor: w.amountMinor }));
}
