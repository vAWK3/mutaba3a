import type { IssuedDocumentRecord, PaymentMethod } from '../../repositories/ports.js';
import type { AccountChoice, GlEntry, Proposal, ProposedLine, RuleContext } from '../journal.js';
import type { SystemRole } from '../records.js';
import { roundHalfUpDiv, type VatTreatment } from '../../vat.js';

/** MUT-1282 (general-ledger.md T7): what the posting rules share. Every rule puts its control account's line first. */

/** How money moved: the card or bank account named on the record, its kind, its method, and whether a cheque record carries it. */
export interface Money {
  method: PaymentMethod | null;
  paymentAccountId: string | null;
  paymentAccountKind: 'CARD' | 'BANK' | null;
  /** A cheque record follows it from hand to bank. */
  byCheque: boolean;
}

/** The document that prints a record's money, when one was issued. */
export type BackingDocument = Pick<IssuedDocumentRecord, 'id' | 'baseCurrency' | 'fxRate' | 'fxRateDate'>;

const to = (role: SystemRole): AccountChoice => ({ role });
export const CUSTOMERS = to('CUSTOMERS_CONTROL');
export const SUPPLIERS = to('SUPPLIERS_CONTROL');
export const VAT_OUTPUT = to('VAT_OUTPUT');
export const VAT_INPUT = to('VAT_INPUT');
export const CHEQUES_ISSUED = to('CHEQUES_ISSUED');
export const BAD_DEBTS = to('BAD_DEBTS');
export const WITHHELD = to('WITHHOLDING_RECEIVABLE');
export const CHEQUES_IN_HAND: AccountChoice = { map: 'PAYMENT_METHOD', key: 'CHEQUE' };

/**
 * Where money sits once it is in or out of an account: the named account's mapping, else its method's. A cheque nobody
 * recorded the details of has no state to follow, and "not answered" names no method: both read as the bank.
 */
export function settledAccount(money: Money): AccountChoice {
  if (money.paymentAccountId) return { map: 'PAYMENT_ACCOUNT', key: money.paymentAccountId, paymentAccountKind: money.paymentAccountKind ?? 'BANK' };
  return { map: 'PAYMENT_METHOD', key: money.method === null || money.method === 'CHEQUE' ? 'OTHER' : money.method };
}
export const moneyIn = (money: Money): AccountChoice => (money.byCheque ? CHEQUES_IN_HAND : settledAccount(money));
export const moneyOut = (money: Money): AccountChoice => (money.byCheque ? CHEQUES_ISSUED : settledAccount(money));

export function incomeAccount(treatment: VatTreatment, rateBasisPoints: number): AccountChoice {
  if (treatment === 'EXEMPT') return { map: 'INCOME_RATE', key: 'EXEMPT' };
  if (treatment === 'ZERO_RATED') return { map: 'INCOME_RATE', key: 'ZERO' };
  return treatment === 'STANDARD_RATED' && rateBasisPoints > 0 ? { map: 'INCOME_RATE', key: String(rateBasisPoints) } : to('INCOME_DEFAULT');
}
/** Income nobody recorded a VAT treatment for. An exempt dealer's is exempt. */
export const plainIncome = (context: RuleContext): AccountChoice => (context.template === 'EXEMPT' ? { map: 'INCOME_RATE', key: 'EXEMPT' } : to('INCOME_DEFAULT'));

export const expenseAccount = (categoryId: string | null): AccountChoice => (categoryId ? { map: 'EXPENSE_CATEGORY', key: categoryId } : to('EXPENSE_UNCATEGORISED'));

/** A purchase's cost and input VAT. With no split recorded, or a dealer who takes no input VAT back, it is all cost. */
export function purchaseSplit(context: RuleContext, gross: bigint, vat: bigint | null): { cost: bigint; vat: bigint } {
  const reclaimed = context.template === 'EXEMPT' || context.template === 'NONPROFIT' ? 0n : (vat ?? 0n);
  return { cost: gross - reclaimed, vat: reclaimed };
}

export function documentRate(document: BackingDocument | null, currency: string, context: RuleContext): Proposal['fixedRate'] {
  if (!document?.fxRate || document.baseCurrency !== context.homeCurrency || currency === context.homeCurrency) return null;
  return { rate: document.fxRate, date: document.fxRateDate ?? null, source: 'document' };
}

/** The rate another record's entry stands at, for money that undoes part of it. */
export function entryRate(entry: GlEntry | null): Proposal['fixedRate'] {
  const control = entry?.lines[0];
  return control?.rateSource ? { rate: control.rate, date: control.rateDate, source: 'record' } : null;
}

/** `part` of a record's control amount, at the home value its entry holds. Undefined: the entry's own rate applies. */
export function homeShare(entry: GlEntry | null, part: bigint): bigint | undefined {
  const control = entry?.lines[0];
  if (!control?.rateSource) return undefined;
  return roundHalfUpDiv(part * (control.debitMinor + control.creditMinor), control.originalMinor);
}

export const line = (choice: AccountChoice, side: ProposedLine['side'], amountMinor: bigint, currency: string, rest: Partial<ProposedLine> = {}): ProposedLine => ({ to: choice, side, amountMinor, currency, ...rest });
