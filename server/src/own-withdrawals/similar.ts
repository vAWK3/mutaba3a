import { addDays, daysBetween, type IsoDate } from '../dates.js';
import { listAll } from '../repositories/list-all.js';
import type { LedgerStore, OwnWithdrawalRecord } from '../repositories/ports.js';

/** Income on You this close to a withdrawal, and of the same amount, may be the same money logged by hand. */
export const SIMILAR_WITHIN_DAYS = 3;

export interface SimilarIncome {
  kind: 'received' | 'own_withdrawal';
  id: string;
  occurredOn: IsoDate;
}

/** What You already has that may be this withdrawal, nearest day first. It is only said: nothing is changed or merged. */
export async function similarIncome(store: Pick<LedgerStore, 'payments' | 'ownWithdrawals'>, youId: string, personUserId: string, made: Pick<OwnWithdrawalRecord, 'id' | 'amountMinor' | 'currency' | 'occurredOn'>): Promise<SimilarIncome[]> {
  const range = { from: addDays(made.occurredOn, -SIMILAR_WITHIN_DAYS), to: addDays(made.occurredOn, SIMILAR_WITHIN_DAYS) };
  const [payments, withdrawals] = await Promise.all([
    listAll((cursor) => store.payments.list(youId, { status: 'POSTED', receivedAfter: range.from, receivedBefore: range.to }, { limit: 200, cursor })),
    store.ownWithdrawals.listByPerson(personUserId, range),
  ]);
  const same = (r: { amountMinor: bigint; currency: string }) => r.amountMinor === made.amountMinor && r.currency === made.currency;
  const away = (r: SimilarIncome) => Math.abs(daysBetween(made.occurredOn, r.occurredOn));
  return [
    ...payments.filter(same).map((p): SimilarIncome => ({ kind: 'received', id: p.id, occurredOn: p.receivedOn })),
    ...withdrawals.filter((w) => w.id !== made.id && same(w)).map((w): SimilarIncome => ({ kind: 'own_withdrawal', id: w.id, occurredOn: w.occurredOn })),
  ].sort((a, b) => away(a) - away(b) || (a.id < b.id ? -1 : 1));
}
