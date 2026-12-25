import { ApiError } from '../errors.js';
import { DRAWINGS_CODE, keepsDrawings } from './templates.js';
import { CONTROL_ROLES, type AccountType, type ChartSnapshot, type GlAccount, type GlBooks, type MappingKind } from './records.js';

/** MUT-1280: the chart's rules, pure over a snapshot. */
export interface NewAccount {
  code: string;
  nameAr: string;
  nameEn: string;
  nameHe: string;
  type: AccountType;
  parentId?: string | null | undefined;
  form6111Code?: string | null | undefined;
}

export type AccountPatch = { [K in 'nameAr' | 'nameEn' | 'nameHe' | 'form6111Code']?: GlAccount[K] | undefined };

export const booksNotOpen = () => new ApiError('CONFLICT', 'This profile has no books yet', { reason: 'BOOKS_NOT_OPEN' });
/** MUT-1283: the books hold nothing dated before the day they open on. */
export function assertInBooks(books: Pick<GlBooks, 'openingDate'>, date: string, field: string): void {
  if (books.openingDate && date < books.openingDate) throw new ApiError('VALIDATION_FAILED', 'The books open later than this date', { field, reason: 'BEFORE_BOOKS', openingDate: books.openingDate });
}
const versionMismatch = (currentVersion: number) => new ApiError('CONFLICT', 'The account changed since you read it; re-read and retry with the current version', { reason: 'VERSION_MISMATCH', currentVersion });
export const hasChildren = (accounts: readonly GlAccount[], id: string) => accounts.some((a) => a.parentId === id);

/** Why an account can't take postings, or null when it can: an archived or a group account is never a target. */
export function postingRefusal(accounts: readonly GlAccount[], accountId: string): 'UNKNOWN' | 'ARCHIVED' | 'GROUP' | null {
  const account = accounts.find((a) => a.id === accountId);
  if (!account) return 'UNKNOWN';
  if (account.archivedAt) return 'ARCHIVED';
  return hasChildren(accounts, accountId) ? 'GROUP' : null;
}

export function assertPostable(accounts: readonly GlAccount[], accountId: string): void {
  const refusal = postingRefusal(accounts, accountId);
  if (refusal) throw new ApiError('ACCOUNT_NOT_POSTABLE', 'Records can’t post to this account', { reason: refusal, accountId });
}

/** MUT-1282: a control account is what its records add up to, so nothing else is mapped onto it. Cheques in hand is where cheques go. */
export function assertMappable(accounts: readonly GlAccount[], kind: MappingKind, key: string, accountId: string): void {
  const role = accounts.find((a) => a.id === accountId)?.systemRole;
  if (!role || !CONTROL_ROLES.has(role) || (role === 'CHEQUES_IN_HAND' && kind === 'PAYMENT_METHOD' && key === 'CHEQUE')) return;
  throw new ApiError('ACCOUNT_NOT_POSTABLE', 'Records can’t be mapped to a control account', { reason: 'CONTROL', accountId });
}

export function accountOf(snapshot: ChartSnapshot, id: string, expectedVersion: number): GlAccount {
  const account = snapshot.accounts.find((a) => a.id === id);
  if (!account) throw new ApiError('NOT_FOUND', 'Account not found');
  if (account.version !== expectedVersion) throw versionMismatch(account.version);
  return account;
}

export function newAccount(snapshot: ChartSnapshot, organizationId: string, id: string, input: NewAccount): GlAccount {
  if (!snapshot.books) throw booksNotOpen();
  if (snapshot.accounts.some((a) => a.code === input.code)) throw new ApiError('ACCOUNT_CODE_TAKEN', 'Another account has this code', { code: input.code });
  const parentId = input.parentId ?? null;
  if (parentId) assertMayGroup(snapshot, parentId, input.type);
  return { id, organizationId, code: input.code, nameAr: input.nameAr, nameEn: input.nameEn, nameHe: input.nameHe, type: input.type, parentId, form6111Code: input.form6111Code ?? null, systemRole: null, allowManual: true, archivedAt: null, version: 1 };
}

/** MUT-2531: a sole trader's drawings account has no system role, but Pay yourself posts to it by its code. */
const isDrawings = (snapshot: ChartSnapshot, account: GlAccount): boolean => account.code === DRAWINGS_CODE && snapshot.books !== null && keepsDrawings(snapshot.books.template);

/** A parent stops taking postings, so it can't be an account that already takes them (a system one, a mapped one, one with lines). */
function assertMayGroup(snapshot: ChartSnapshot, parentId: string, type: AccountType): void {
  const parent = snapshot.accounts.find((a) => a.id === parentId);
  const reason = !parent ? 'UNKNOWN_PARENT' : parent.type !== type ? 'PARENT_TYPE' : parent.archivedAt ? 'PARENT_ARCHIVED' : parent.systemRole || isDrawings(snapshot, parent) || snapshot.mappings.some((m) => m.accountId === parentId) || snapshot.usedAccountIds.has(parentId) ? 'PARENT_POSTS' : null;
  if (reason) throw new ApiError('VALIDATION_FAILED', 'This account can’t group others', { reason, field: 'parentId' });
}

export function patched(account: GlAccount, patch: AccountPatch): GlAccount {
  const next = { ...account, ...(Object.fromEntries(Object.entries(patch).filter(([, value]) => value !== undefined)) as Partial<GlAccount>) };
  const changed = next.nameAr !== account.nameAr || next.nameEn !== account.nameEn || next.nameHe !== account.nameHe || next.form6111Code !== account.form6111Code;
  return changed ? { ...next, version: account.version + 1 } : account;
}

/** The refusals shared by archive and delete: a system account stays, and so does one something posts to. */
function assertRemovable(snapshot: ChartSnapshot, account: GlAccount): void {
  if (account.systemRole || isDrawings(snapshot, account)) throw new ApiError('SYSTEM_ACCOUNT', 'A system account can’t be archived or deleted', { systemRole: account.systemRole });
  if (snapshot.mappings.some((m) => m.accountId === account.id)) throw new ApiError('CONFLICT', 'Records are mapped to this account; map them elsewhere first', { reason: 'ACCOUNT_MAPPED' });
  if (snapshot.accounts.some((a) => a.parentId === account.id && !a.archivedAt)) throw new ApiError('CONFLICT', 'This account groups others', { reason: 'ACCOUNT_HAS_CHILDREN' });
}

export function archived(snapshot: ChartSnapshot, account: GlAccount, at: Date): GlAccount {
  if (account.archivedAt) return account;
  assertRemovable(snapshot, account);
  return { ...account, archivedAt: at, version: account.version + 1 };
}

export function assertDeletable(snapshot: ChartSnapshot, account: GlAccount): void {
  assertRemovable(snapshot, account);
  if (snapshot.usedAccountIds.has(account.id)) throw new ApiError('ACCOUNT_HAS_LINES', 'This account has journal lines; archive it instead');
  if (hasChildren(snapshot.accounts, account.id)) throw new ApiError('CONFLICT', 'This account groups others', { reason: 'ACCOUNT_HAS_CHILDREN' });
}
