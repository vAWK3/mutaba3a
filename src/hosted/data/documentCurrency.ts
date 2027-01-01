import { currencyExponent, type Currency } from '../../lib/utils';
import type { IssuedDocType, IssuingRules } from '../api/client';

/**
 * MUT-1955 (epic MUT-566, Basel's pick B+C, 2026-12-19): the currency is chosen on the document itself. A pill on the
 * Price column and the totals changes it (B); the client's last document's currency is offered under the client (C).
 * Pure rules, so the drawer and its tests share them; the phone keeps the same rules (design §11).
 */

/** What fixes a document's currency: the entry, the original, or the quote it comes from. */
export type CurrencyLock = 'income' | 'owed' | 'original' | 'quote';

/** The start fields that decide a lock (a subset of IssueStart, so this module never imports the drawer). */
export interface CurrencyStart {
  fromEntry?: { kind: 'owed' | 'received' | 'bundle' };
  originalId?: string;
  appliesToDocumentId?: string;
  quote?: unknown;
  /** MUT-2545: the quote a new round replaces. */
  replaces?: unknown;
}

/**
 * The lock a start puts on the currency, or null when the person may choose. An entry keeps its own (the server's
 * ENTRY_MISMATCH); a credit note, a receipt or invoice for an earlier document keeps that document's; a conversion keeps
 * the quote's. A similar document or a repeat starts in its source's currency and stays changeable (Q6).
 */
export function currencyLockOf(start: CurrencyStart, docType: IssuedDocType): CurrencyLock | null {
  if (start.quote || start.replaces) return 'quote';
  if (start.fromEntry) return start.fromEntry.kind === 'owed' ? 'owed' : 'income';
  if (start.originalId && docType === 'CREDIT_NOTE') return 'original';
  if (start.appliesToDocumentId) return 'original';
  return null;
}

/** The currencies a document may be issued in now: ILS alone while the owner's foreign gate is off. */
export const issuingCurrenciesOf = (rules: IssuingRules | undefined | null): readonly string[] => rules?.rules?.currency.issuing ?? ['ILS'];

/** MUT-2420: the currency documents are issued in unless another is chosen: the rules', shekels until they are read. */
export const baseCurrencyOf = (rules: IssuingRules | undefined | null): string => rules?.rules?.currency.base ?? 'ILS';

/** Q7/Q8: the control shows on a money document while more than one currency is issuable; never on a delivery note. */
export const currencyControlShown = (docType: IssuedDocType, issuing: readonly string[]): boolean => issuing.length > 1 && docType !== 'DELIVERY_NOTE';

/**
 * Option C: the client's last document's currency, offered while the person has not chosen one and the document is not
 * locked, when it is issuable and differs from the current one. Never a guess from the client's country.
 */
export function offeredCurrency(input: { lastCurrency: string | null | undefined; current: string; issuing: readonly string[]; locked: boolean; chosen: boolean }): string | null {
  const { lastCurrency, current, issuing, locked, chosen } = input;
  if (locked || chosen || !lastCurrency || lastCurrency === current || !issuing.includes(lastCurrency)) return null;
  return lastCurrency;
}

/** The contract's way to name a currency without sending it (ADR-090). */
export const currencyKind = (currency: string, base = 'ILS'): 'base' | 'foreign' => (currency === base ? 'base' : 'foreign');

/** The code with its sign, as the menu and the pill show it (the others have no sign of their own in use). */
const SIGNS: Readonly<Record<string, string>> = { ILS: '₪', USD: '$', EUR: '€', GBP: '£' };
export const currencyOptionLabel = (code: string): string => (SIGNS[code] ? `${code} ${SIGNS[code]}` : code);

/** A 422 ENTRY_MISMATCH on the currency: the server's answer to a document that left its entry's currency. */
export const entryCurrencyRefused = (details: unknown): boolean => {
  const d = details as { reason?: unknown; mismatch?: unknown } | null | undefined;
  return d?.reason === 'ENTRY_MISMATCH' && d.mismatch === 'currency';
};

/**
 * MUT-1955 follow-up (Basel, 2026-12-19, Q5): a price picked from the other-currencies list keeps its own number. The
 * decimals a currency holds are its minor units (JOD and KWD three, the rest two; the server's parseMoney reads the same).
 */
export const priceDecimalsOf = (currency: string): number => currencyExponent(currency as Currency) ?? 2;

/** MUT-2821: a typed price or discount the currency holds: digits, then at most its decimals. */
export const validPrice = (raw: string, currency: string): boolean => new RegExp(`^\\d{1,13}(\\.\\d{1,${priceDecimalsOf(currency)}})?$`).test(raw.trim());

/** A number that has more decimals than the document's currency holds (a JOD price on a USD or ILS document). */
export function priceTooPrecise(raw: string, currency: string): boolean {
  const m = /^\d{1,13}\.(\d+)$/.exec(raw.trim());
  return m !== null && m[1]!.length > priceDecimalsOf(currency);
}
