import { parseAmountInput } from '../../../lib/utils';
import type { Language } from '../../../lib/i18n/types';
import type { Currency, LedgerAccount, LedgerEntrySummary, LedgerManualEntry, LedgerTrialBalance } from '../../api/client';
import { minorToDecimal } from '../../format/currencies';

/**
 * MUT-1288 (epic MUT-1277; `.claude/designs/mut-1277/ux-refined.md`): the ledger views' rules, pure so each is a unit test.
 * The figures are the server's: nothing here adds up a report. Only a hand-written entry's draft is summed, in minor units.
 */

// ---- The search ----------------------------------------------------------------------------------------------------

export type LedgerReport = 'tb' | 'pl' | 'bs' | 'journal';
export type LedgerPanel = 'accounts' | 'held' | 'close';
export interface LedgerSearch {
  /** Absent: the trial balance. */
  lv?: Exclude<LedgerReport, 'tb'>;
  /** Absent: accrual. */
  basis?: 'cash';
  /** The open account card: the account's id, or the derived key on the cash basis. */
  account?: string;
  /** The open journal entry; with `account`, opened from that card. */
  gl?: string;
  newEntry?: true;
  ledger?: LedgerPanel;
}

const UUID = /^[0-9a-f-]{36}$/i;
const ACCOUNT_KEY = /^[\w.-]{1,80}$/;
const REPORTS = ['pl', 'bs', 'journal'] as const;
const PANELS = ['accounts', 'held', 'close'] as const;

/** Only the ledger's own keys, each checked. */
export function parseLedgerSearch(raw: Record<string, unknown>): LedgerSearch {
  const lv = REPORTS.find((v) => v === raw.lv);
  const ledger = PANELS.find((v) => v === raw.ledger);
  // The router reads a bare number as one: an account key of digits is still a key.
  const account = typeof raw.account === 'string' || typeof raw.account === 'number' ? String(raw.account) : '';
  return {
    ...(lv ? { lv } : {}),
    ...(raw.basis === 'cash' ? { basis: 'cash' as const } : {}),
    ...(ACCOUNT_KEY.test(account) ? { account } : {}),
    ...(typeof raw.gl === 'string' && UUID.test(raw.gl) ? { gl: raw.gl } : {}),
    ...(raw.newEntry === true || raw.newEntry === 'true' || raw.newEntry === 1 ? { newEntry: true as const } : {}),
    ...(ledger ? { ledger } : {}),
  };
}

/** What is open belongs to the client left behind; the view, the basis and the period go along. */
export function withoutOpen<T extends LedgerSearch>(search: T): T {
  const rest = { ...search };
  delete rest.account;
  delete rest.gl;
  delete rest.newEntry;
  delete rest.ledger;
  return rest;
}

/** One level up: from an entry to the card it was opened from, else out. */
export const upOne = (search: LedgerSearch): Pick<LedgerSearch, 'account' | 'gl'> => (search.gl && search.account ? { account: search.account, gl: undefined } : { account: undefined, gl: undefined });

// ---- Figures -------------------------------------------------------------------------------------------------------

/** A balance is debit less credit; a credit one is shown as its amount and the word, never with a minus. */
export function inItsSense(balance: string): { amount: string; credit: boolean } {
  return balance.startsWith('-') ? { amount: balance.slice(1), credit: !/^-0*(\.0+)?$/.test(balance) } : { amount: balance, credit: false };
}

const TYPES = ['ASSET', 'LIABILITY', 'EQUITY', 'INCOME', 'EXPENSE'] as const;
export type AccountType = (typeof TYPES)[number];

/** Rows under their type, in the order an accountant reads them; a type with no row is left out. */
export function groupByType<Row extends { type: AccountType }>(rows: readonly Row[]): Array<{ type: AccountType; rows: Row[] }> {
  return TYPES.flatMap((type) => {
    const own = rows.filter((r) => r.type === type);
    return own.length > 0 ? [{ type, rows: own }] : [];
  });
}

/** The accounts ↑ ↓ walk while a card is open: the trial balance's rows, as shown. */
export function neighbourOf(rows: LedgerTrialBalance['rows'], accountId: string, step: 1 | -1): string | null {
  const shown = groupByType(rows).flatMap((g) => g.rows);
  const at = shown.findIndex((r) => r.accountId === accountId);
  return at < 0 ? null : (shown[at + step]?.accountId ?? null);
}

export const nameIn = (names: { ar: string; en: string; he: string }, language: Language): string => names[language];
export const accountName = (account: Pick<LedgerAccount, 'nameAr' | 'nameEn' | 'nameHe'>, language: Language): string => nameIn({ ar: account.nameAr, en: account.nameEn, he: account.nameHe }, language);

/** The word for an entry's kind (`hosted.ledgerBooks.kinds.*`). */
export const kindKey = (kind: LedgerEntrySummary['kind']): string => `hosted.ledgerBooks.kinds.${kind}`;

// ---- A hand-written entry ------------------------------------------------------------------------------------------

export interface DraftLine {
  /** Of this draft only, for React's keys and focus. */
  key: string;
  accountId: string | null;
  debit: string;
  credit: string;
  memo: string;
}
export interface Draft {
  entryDate: string;
  memo: string;
  lines: DraftLine[];
}

let lineCount = 0;
export const blankLine = (): DraftLine => ({ key: `l${(lineCount += 1)}`, accountId: null, debit: '', credit: '', memo: '' });
export const blankDraft = (entryDate: string): Draft => ({ entryDate, memo: '', lines: [blankLine(), blankLine()] });
const isBlank = (line: DraftLine) => !line.accountId && !line.debit.trim() && !line.credit.trim() && !line.memo.trim();
/** Whether closing would lose anything. */
export const hasContent = (draft: Draft): boolean => draft.memo.trim() !== '' || draft.lines.some((l) => !isBlank(l));

/** An account that groups others, is archived, or is kept by its records takes no hand-written line. */
export function lineRefusal(accounts: readonly LedgerAccount[], accountId: string | null): 'control' | 'closed' | null {
  if (!accountId) return null;
  const account = accounts.find((a) => a.id === accountId);
  if (!account || account.archivedAt || accounts.some((a) => a.parentId === accountId)) return 'closed';
  return account.allowManual ? null : 'control';
}

const minorOf = (text: string, currency: Currency): number | null => (text.trim() === '' ? 0 : parseAmountInput(text, { currency }));

export interface DraftTotals {
  debit: string;
  credit: string;
  difference: string;
  /** Debits and credits are equal and above zero. */
  balanced: boolean;
}
export function totalsOfDraft(draft: Draft, currency: Currency): DraftTotals {
  const sum = (side: 'debit' | 'credit') => draft.lines.reduce((total, l) => total + Math.max(0, minorOf(l[side], currency) ?? 0), 0);
  const [debit, credit] = [sum('debit'), sum('credit')];
  return { debit: minorToDecimal(debit, currency), credit: minorToDecimal(credit, currency), difference: minorToDecimal(Math.abs(debit - credit), currency), balanced: debit === credit && debit > 0 };
}

/** The entry to post, or null while it is not one: two full lines, every amount readable, equal sides, no refused account. */
export function entryOfDraft(draft: Draft, accounts: readonly LedgerAccount[], currency: Currency): LedgerManualEntry | null {
  const lines = draft.lines.filter((l) => !isBlank(l));
  if (!draft.entryDate || lines.length < 2 || !totalsOfDraft(draft, currency).balanced) return null;
  const posted: LedgerManualEntry['lines'] = [];
  for (const line of lines) {
    const [debit, credit] = [minorOf(line.debit, currency), minorOf(line.credit, currency)];
    if (!line.accountId || lineRefusal(accounts, line.accountId) || debit === null || credit === null || debit < 0 || credit < 0 || debit > 0 === credit > 0) return null;
    posted.push({ accountId: line.accountId, currency, ...(debit > 0 ? { debit: minorToDecimal(debit, currency) } : { credit: minorToDecimal(credit, currency) }), ...(line.memo.trim() ? { memo: line.memo.trim() } : {}) });
  }
  return { entryDate: draft.entryDate, ...(draft.memo.trim() ? { memo: draft.memo.trim() } : {}), lines: posted };
}

// ---- Drafts kept for the session, one per client -------------------------------------------------------------------

const draftKey = (profileId: string) => `mtb3a.ledger-draft.${profileId}`;
export function keepDraft(profileId: string, draft: Draft | null): void {
  try {
    if (draft && hasContent(draft)) sessionStorage.setItem(draftKey(profileId), JSON.stringify(draft));
    else sessionStorage.removeItem(draftKey(profileId));
  } catch {
    // Storage is off: the draft lives as long as the drawer.
  }
}
export function keptDraft(profileId: string): Draft | null {
  try {
    const kept = JSON.parse(sessionStorage.getItem(draftKey(profileId)) ?? 'null') as Draft | null;
    // Fresh keys: a kept line's could meet a new one's after a reload.
    return kept && Array.isArray(kept.lines) ? { ...kept, lines: kept.lines.map((l) => ({ ...l, key: blankLine().key })) } : null;
  } catch {
    return null;
  }
}

// ---- Partner parts and years ---------------------------------------------------------------------------------------

/** `SONDOK:pos.daily_close:card_isracard` in its parts. */
export function partnerKey(key: string): { app: string; event: string; part: string } {
  const [app = '', event = '', part = ''] = key.split(':');
  return { app, event, part };
}

/** A VAT rate's key, in basis points, as the percentage people write: `1800` → `18`, `1750` → `17.5`. */
export const percentOf = (basisPoints: string): string => basisPoints.padStart(3, '0').replace(/(\d{2})$/, '.$1').replace(/\.?0+$/, '');

/** The months of `year` that are still open, as `YYYY-MM`. */
export function openMonths(year: number, closedThrough: string | null): string[] {
  return Array.from({ length: 12 }, (_, i) => `${year}-${String(i + 1).padStart(2, '0')}`).filter((month) => !closedThrough || month > closedThrough);
}

/** The Bookkeeper's page: the ledger's keys and the period's. */
export function parseLedgerPageSearch(raw: Record<string, unknown>): LedgerSearch & { preset?: 'month' | 'quarter' | 'year' | 'custom'; from?: string; to?: string } {
  const month = (value: unknown) => (typeof value === 'string' && /^\d{4}-(0[1-9]|1[0-2])$/.test(value) ? value : undefined);
  const preset = (['month', 'quarter', 'year', 'custom'] as const).find((p) => p === raw.preset);
  const [from, to] = [month(raw.from), month(raw.to)];
  return { ...parseLedgerSearch(raw), ...(preset ? { preset } : {}), ...(from ? { from } : {}), ...(to ? { to } : {}) };
}
