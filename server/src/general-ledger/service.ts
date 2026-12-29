import { randomUUID } from 'node:crypto';
import { todayIn } from '../dates.js';
import { ApiError } from '../errors.js';
import type { DealerType } from '../issuing/types.js';
import type { LedgerStore, Organization } from '../repositories/ports.js';
import { accountOf, archived, assertDeletable, assertMappable, assertPostable, booksNotOpen, newAccount, patched, type AccountPatch, type NewAccount } from './chart.js';
import { keyShapeOk } from './mappings.js';
import { dealerTypeOfProfile } from './reader.js';
import type { BooksStatus, GlAccount, GlBooks, GlMapping, MappingKind } from './records.js';
import { templateFor } from './templates.js';
import { rulesOf } from '../jurisdictions/index.js';

/** MUT-1280: the one service behind both route families and the operator's CLI. */
export async function openBooks(store: LedgerStore, organization: Organization, options: { at: Date; status: BooksStatus }): Promise<GlBooks> {
  const [template, rules] = await Promise.all([dealerTypeOfProfile(store, organization.id), rulesOf(store, organization.id)]);
  return store.generalLedger.change(organization.id, (snapshot) => {
    if (snapshot.books) throw new ApiError('CONFLICT', 'This profile’s books are already open', { reason: 'BOOKS_OPEN' });
    if (snapshot.defaultCurrency === null) throw new ApiError('NOT_FOUND', 'Not found');
    const { books, accounts } = newBooks(organization, snapshot.defaultCurrency, template, { ...options, taxFormLines: rules.offers.taxFormLines });
    return { change: { openBooks: books, putAccounts: accounts }, result: books };
  });
}

/** The books and chart a profile starts from. Waiting for the replay, they open on the first day of this year: earlier years go into one entry. */
export function newBooks(organization: Pick<Organization, 'id' | 'timezone'>, homeCurrency: string, template: DealerType, options: { at: Date; status: BooksStatus; taxFormLines: boolean }): { books: GlBooks; accounts: GlAccount[] } {
  const active = options.status === 'ACTIVE';
  return {
    books: { organizationId: organization.id, status: options.status, homeCurrency, template, activatedAt: active ? options.at : null, createdAt: options.at, openingDate: active ? null : `${todayIn(organization.timezone, options.at).slice(0, 4)}-01-01` },
    accounts: templateFor(template, options.taxFormLines).map((t): GlAccount => ({ ...t, id: randomUUID(), organizationId: organization.id, parentId: null, archivedAt: null, version: 1 })),
  };
}

export const readChart = (store: LedgerStore, organizationId: string) => store.generalLedger.read(organizationId);

export function addAccount(store: LedgerStore, organizationId: string, input: NewAccount): Promise<GlAccount> {
  return store.generalLedger.change(organizationId, (snapshot) => {
    const account = newAccount(snapshot, organizationId, randomUUID(), input);
    return { change: { putAccounts: [account] }, result: account };
  });
}

/** `changed` false: the write asked for what is already there, so nothing moved and nothing is audited. */
export interface AccountResult {
  account: GlAccount;
  changed: boolean;
}

function changeAccount(store: LedgerStore, organizationId: string, id: string, expectedVersion: number, next: (snapshot: Parameters<typeof accountOf>[0], account: GlAccount) => GlAccount): Promise<AccountResult> {
  return store.generalLedger.change(organizationId, (snapshot) => {
    const before = accountOf(snapshot, id, expectedVersion);
    const account = next(snapshot, before);
    const changed = account.version !== before.version;
    return { change: changed ? { putAccounts: [account] } : {}, result: { account, changed } };
  });
}

export const updateAccount = (store: LedgerStore, organizationId: string, id: string, expectedVersion: number, patch: AccountPatch) =>
  changeAccount(store, organizationId, id, expectedVersion, (_, account) => patched(account, patch));

export const archiveAccount = (store: LedgerStore, organizationId: string, id: string, expectedVersion: number, at: Date) =>
  changeAccount(store, organizationId, id, expectedVersion, (snapshot, account) => archived(snapshot, account, at));

export function deleteAccount(store: LedgerStore, organizationId: string, id: string, expectedVersion: number): Promise<GlAccount> {
  return store.generalLedger.change(organizationId, (snapshot) => {
    const account = accountOf(snapshot, id, expectedVersion);
    assertDeletable(snapshot, account);
    return { change: { deleteAccountIds: [id] }, result: account };
  });
}

const unknownKey = () => new ApiError('VALIDATION_FAILED', 'Unknown mapping key', { reason: 'UNKNOWN_MAPPING_KEY', field: 'key' });

async function assertKey(store: LedgerStore, organizationId: string, kind: MappingKind, key: string): Promise<void> {
  if (!keyShapeOk(kind, key)) throw unknownKey();
  if (kind !== 'EXPENSE_CATEGORY' && kind !== 'PAYMENT_ACCOUNT') return;
  const isId = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(key);
  const found = isId && (await (kind === 'EXPENSE_CATEGORY' ? store.expenseCategories : store.paymentAccounts).getById(organizationId, key));
  if (!found) throw unknownKey();
}

export interface MappingResult {
  /** Null: the key is unmapped and posts to its default. */
  mapping: GlMapping | null;
  changed: boolean;
}

/** Sets or (accountId null) clears one mapping. `expectedVersion` null or 0: the key is unmapped now. */
export async function putMapping(store: LedgerStore, organizationId: string, input: { kind: MappingKind; key: string; accountId: string | null; expectedVersion: number | null }): Promise<MappingResult> {
  const { kind, key, accountId } = input;
  // Clearing needs no live key: a mapping of a record that is gone can still be removed.
  if (accountId !== null) await assertKey(store, organizationId, kind, key);
  return store.generalLedger.change<MappingResult>(organizationId, (snapshot) => {
    if (!snapshot.books) throw booksNotOpen();
    const current = snapshot.mappings.find((m) => m.kind === kind && m.key === key) ?? null;
    if ((input.expectedVersion ?? 0) !== (current?.version ?? 0)) {
      throw new ApiError('CONFLICT', 'The mapping changed since you read it; re-read and retry with the current version', { reason: 'VERSION_MISMATCH', currentVersion: current?.version ?? 0 });
    }
    if (accountId === null) return { change: current ? { deleteMappings: [{ kind, key }] } : {}, result: { mapping: null, changed: current !== null } };
    if (current?.accountId === accountId) return { change: {}, result: { mapping: current, changed: false } };
    assertPostable(snapshot.accounts, accountId);
    assertMappable(snapshot.accounts, kind, key, accountId);
    const mapping: GlMapping = { organizationId, kind, key, accountId, version: (current?.version ?? 0) + 1 };
    return { change: { putMappings: [mapping] }, result: { mapping, changed: true } };
  });
}
