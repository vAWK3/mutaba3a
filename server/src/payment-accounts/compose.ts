import { ApiError } from '../errors.js';
import type { LedgerStore, PaymentAccountSummary, PaymentMethod } from '../repositories/ports.js';
import { paymentAccountSummaryOf } from '../serializers.js';
import { accountKindFor, assertAccountFits, type AccountUse } from './rules.js';

/**
 * MUT-1472 (ADR-482): which account a payment names, as every write that takes `paymentAccountId` resolves it.
 *
 * - `null` names none.
 * - an id must be this profile's live account of the kind the method takes (rules.ts `assertAccountFits`).
 * - absent on a create (`defaultWhenAbsent`) takes the kind's default, when the method takes an account and one is set.
 * - absent otherwise keeps what the row has (`undefined`).
 */
export async function resolvePaymentAccount(
  store: Pick<LedgerStore, 'paymentAccounts'>,
  organizationId: string,
  use: AccountUse,
  method: PaymentMethod | null | undefined,
  requested: string | null | undefined,
  options: { defaultWhenAbsent: boolean },
): Promise<string | null | undefined> {
  if (requested === null) return null;
  if (requested === undefined) {
    if (!options.defaultWhenAbsent) return undefined;
    const kind = accountKindFor(use, method);
    if (kind === null) return null;
    return (await store.paymentAccounts.defaultFor(organizationId, kind))?.id ?? null;
  }
  const account = await store.paymentAccounts.getById(organizationId, requested);
  if (!account) throw new ApiError('VALIDATION_FAILED', 'No such card or bank account on this profile', { reason: 'PAYMENT_ACCOUNT_NOT_FOUND', field: 'paymentAccountId' });
  assertAccountFits(use, method, account);
  return account.id;
}

/**
 * An update that changes the method or the account: the account the row ends with. A method change with no account
 * named moves to the new kind's default (or none, for cash and cheque); an account named alone must fit the method
 * the row keeps.
 */
export async function resolveAccountOnChange(
  store: Pick<LedgerStore, 'paymentAccounts'>,
  organizationId: string,
  use: AccountUse,
  current: { method: PaymentMethod | null; paymentAccountId: string | null },
  next: { method?: PaymentMethod | null | undefined; paymentAccountId?: string | null | undefined },
): Promise<string | null | undefined> {
  const methodChanged = next.method !== undefined && next.method !== current.method;
  const method = next.method !== undefined ? next.method : current.method;
  if (next.paymentAccountId !== undefined) return resolvePaymentAccount(store, organizationId, use, method, next.paymentAccountId, { defaultWhenAbsent: false });
  if (!methodChanged) return undefined;
  // The method moved and no account was named: the old one may not fit any more.
  const kept = current.paymentAccountId ? await store.paymentAccounts.getById(organizationId, current.paymentAccountId) : null;
  if (kept && kept.archivedAt === null && accountKindFor(use, method) === kept.kind) return undefined;
  return resolvePaymentAccount(store, organizationId, use, method, undefined, { defaultWhenAbsent: true });
}

/** The profile's accounts (archived too) by id, for serializing the rows that name them. */
export async function accountSummaries(store: Pick<LedgerStore, 'paymentAccounts'>, organizationId: string): Promise<Map<string, PaymentAccountSummary>> {
  const all = await store.paymentAccounts.list(organizationId, { includeArchived: true });
  return new Map(all.map((a) => [a.id, paymentAccountSummaryOf(a)]));
}
