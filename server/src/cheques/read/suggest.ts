import type { ChequeFields } from './extract.js';
import { nameSimilarity } from './direction.js';
import type { LedgerStore } from '../../repositories/ports.js';

/**
 * MUT-1478 AC 9: the prefill a read suggests (never saved): the customer from the MICR account seen on past cheques,
 * else from the drawer's name; and that customer's oldest open Owed in the cheque's currency. Both are suggestions the
 * client shows prefilled.
 */

export interface ChequeMatch {
  customerId: string | null;
  receivableId: string | null;
}

export const NO_MATCH: ChequeMatch = { customerId: null, receivableId: null };
/** A name that must match this well to name a customer. */
const NAME_MATCH = 0.99;
/** Past cheques read for the account lookup: five pages of a hundred (v1; an index by account would replace it). */
const PAST_PAGES = 5;
const PAST_PAGE_SIZE = 100;

type MatchStore = Pick<LedgerStore, 'cheques' | 'payments' | 'customers' | 'receivables'>;

async function customerByPastCheque(store: MatchStore, organizationId: string, fields: ChequeFields): Promise<string | null> {
  const bank = fields.bankCode?.value;
  const branch = fields.branch?.value;
  const account = fields.account?.value;
  if (!bank || !account) return null;
  let cursor = null as Awaited<ReturnType<MatchStore['cheques']['list']>>['nextCursor'];
  for (let page = 0; page < PAST_PAGES; page++) {
    const result = await store.cheques.list(organizationId, { direction: 'RECEIVED' }, { limit: PAST_PAGE_SIZE, cursor });
    for (const cheque of result.items) {
      if (cheque.bankCode !== bank || cheque.account !== account || (branch && cheque.branch !== branch) || !cheque.paymentId) continue;
      const payment = await store.payments.getById(organizationId, cheque.paymentId);
      if (payment?.customerId) return payment.customerId;
    }
    if (!result.nextCursor) break;
    cursor = result.nextCursor;
  }
  return null;
}

async function customerByName(store: MatchStore, organizationId: string, name: string | undefined): Promise<string | null> {
  if (!name) return null;
  const customers = await store.customers.list(organizationId, { status: 'ACTIVE' }, { limit: 200, cursor: null });
  const same = customers.items.filter((c) => nameSimilarity(name, c.name) >= NAME_MATCH && nameSimilarity(c.name, name) >= NAME_MATCH);
  // Two customers by that name is no answer.
  return same.length === 1 ? same[0]!.id : null;
}

export async function suggestMatch(store: MatchStore, organizationId: string, fields: ChequeFields): Promise<ChequeMatch> {
  const customerId = (await customerByPastCheque(store, organizationId, fields)) ?? (await customerByName(store, organizationId, fields.drawerName?.value));
  if (!customerId) return NO_MATCH;
  const currency = fields.currency?.value ?? 'ILS';
  const open = await store.receivables.listEligible(organizationId, customerId, currency);
  const oldest = [...open].sort((a, b) => (a.dueDate < b.dueDate ? -1 : a.dueDate > b.dueDate ? 1 : a.postedAt.getTime() - b.postedAt.getTime()))[0];
  return { customerId, receivableId: oldest?.id ?? null };
}
