import { ISRAELI_BANKS } from '../../../../server/src/banking/israeli-banks';
import type { Language } from '../../../lib/i18n/types';
import type { Bill, ChequeBundleRequest, ChequeDirection, ChequeInput, ChequeRead, CreatePaymentAccountRequest, Currency, PaymentAccount } from '../../api/client';
import { minorToDecimal } from '../../format/currencies';
import { amountError, parseIncomeAmount } from '../incomeForm';

/**
 * MUT-1415 (epic MUT-1401, ADR-493, cheques.md C1/C6): the cheque block's form logic, kept out of the component files
 * (react-refresh lint) and shared with the cheques a business pays with (MUT-1424). Pure: no React, no network.
 *
 * A draft is one cheque on its way to being saved: the fields as text, where each came from (the photo or typed) and
 * which of them the reader was unsure of ("Check this"). The rules mirror the server's (`server/src/cheques/rules.ts`),
 * so a refusal is caught at the field before Save; the server still has the last word.
 */

export const CHEQUE_FIELDS = ['number', 'bankCode', 'bankName', 'branch', 'account', 'maturityOn', 'amount', 'drawerName'] as const;
export type ChequeField = (typeof CHEQUE_FIELDS)[number];
/** The fields a cheque cannot be saved without; the rest (the drawer's name) is optional. */
export const REQUIRED_CHEQUE_FIELDS = ['number', 'bankCode', 'branch', 'account', 'maturityOn', 'amount'] as const satisfies readonly ChequeField[];
export type ChequeSource = 'scan' | 'manual';

/** The reader takes JPEG and PNG, at most 10 MB each (`POST /v1/cheques/read`). */
export const CHEQUE_PHOTO_TYPES = ['image/jpeg', 'image/png'] as const;
export const CHEQUE_PHOTO_MAX_BYTES = 10 * 1024 * 1024;

export type ChequePhotoProblem = 'fileType' | 'fileTooLarge';
export function checkChequePhoto(file: Pick<File, 'type' | 'size'>): ChequePhotoProblem | null {
  if (!(CHEQUE_PHOTO_TYPES as readonly string[]).includes(file.type)) return 'fileType';
  return file.size > CHEQUE_PHOTO_MAX_BYTES ? 'fileTooLarge' : null;
}

/** The reader answers 0 to 1 per field; anything under this is shown open with "Check this" (the server already nulls under 0.6). */
export const SURE_CONFIDENCE = 0.85;
/** Bundles hold at most this many cheques (the server's cap). */
export const MAX_CHEQUES = 60;
/** The server's window for the date written on a cheque, against the day it was handed over (rules.ts). */
const MATURITY_PAST_DAYS = 183;
const MATURITY_FUTURE_DAYS = 3 * 366;

export interface ChequeDraft {
  key: string;
  number: string;
  bankCode: string;
  /** MUT-1825: the bank's name as typed, for a bank outside the Israeli list ("Other bank"). */
  bankName: string;
  branch: string;
  account: string;
  maturityOn: string;
  amount: string;
  drawerName: string;
  imageFileId: string | null;
  readId: string | null;
  source: ChequeSource;
  /** Fields the reader filled. */
  read: ChequeField[];
  /** Fields the reader was unsure of or missed: open, marked Check this. */
  unsure: ChequeField[];
  /** Fields the person changed after the reader filled them. */
  edited: ChequeField[];
  /** A local preview of the photo (an object URL the block revokes). */
  photoUrl: string | null;
  /** The reader sorted it as the business's own cheque (C10): the block offers Record as a payment. */
  own: boolean;
  /** The account's last digits when the reader matched a payment account of the profile (for the "Your own cheque" card). */
  ownAccount: string | null;
  /** The photo could not be read (CHEQUE_UNREADABLE, a timeout, the plan's scan limit): the fields are typed. */
  failed: boolean;
  /** MUT-1424: a cheque the business pays with: the reader's payment account when it matched one of the profile's. */
  paymentAccountId: string | null;
  /** MUT-1827: who the cheque is made out to, as read (the own-cheque card hands it to "What does it pay?"); empty when none was read. */
  payee: string;
}

export function emptyDraft(key: string): ChequeDraft {
  return { key, number: '', bankCode: '', bankName: '', branch: '', account: '', maturityOn: '', amount: '', drawerName: '', imageFileId: null, readId: null, source: 'manual', read: [], unsure: [], edited: [], photoUrl: null, own: false, ownAccount: null, failed: false, paymentAccountId: null, payee: '' };
}

const READ_FIELDS: Record<Exclude<ChequeField, 'maturityOn' | 'bankName'>, keyof ChequeRead['fields']> = {
  number: 'number',
  bankCode: 'bankCode',
  branch: 'branch',
  account: 'account',
  amount: 'amount',
  drawerName: 'drawerName',
};

/** What a reading and an emailed cheque share: the fields read, how sure each is, the photo and the reading that made them. */
export type ChequeReading = Pick<ChequeRead, 'fields' | 'confidence'> & { readId: string; imageFileId: string | null; direction?: ChequeRead['direction']; paymentAccountId?: string | null };

/** One reading as a draft: what it read, marked as read; what it missed or doubted, open with Check this. */
export function draftFromRead(read: ChequeReading, key: string, photoUrl: string | null, side: ChequeDirection = 'RECEIVED'): ChequeDraft {
  const draft = emptyDraft(key);
  const fields = read.fields;
  // A cheque the business pays with names its payee where a received one names its drawer: one field holds either (MUT-1424).
  const name = side === 'ISSUED' ? fields.payeeName : fields.drawerName;
  const values: Record<ChequeField, string | null> = {
    number: fields.number,
    bankCode: fields.bankCode,
    bankName: null,
    branch: fields.branch,
    account: fields.account,
    maturityOn: fields.date,
    amount: fields.amount,
    drawerName: name,
  };
  const confidenceOf = (field: ChequeField): number | undefined => (field === 'maturityOn' ? read.confidence.date : field === 'bankName' ? undefined : field === 'drawerName' && side === 'ISSUED' ? read.confidence.payeeName : read.confidence[READ_FIELDS[field]]);
  for (const field of CHEQUE_FIELDS) {
    const value = values[field];
    if (value !== null && value !== '') {
      draft[field] = value;
      draft.read.push(field);
      const confidence = confidenceOf(field);
      if (confidence !== undefined && confidence < SURE_CONFIDENCE) draft.unsure.push(field);
    } else if ((REQUIRED_CHEQUE_FIELDS as readonly string[]).includes(field)) {
      draft.unsure.push(field);
    }
  }
  return { ...draft, source: 'scan', imageFileId: read.imageFileId, readId: read.readId, photoUrl, own: read.direction === 'ISSUED', ownAccount: read.direction === 'ISSUED' && fields.account ? lastDigits(fields.account) : null, paymentAccountId: read.paymentAccountId ?? null, payee: fields.payeeName ?? '' };
}

const lastDigits = (account: string): string => account.replace(/\D/g, '').slice(-4);

/** One field changed by the person: it keeps its read mark but stops being unsure, and counts as edited when the reader had filled it. */
export function withField(draft: ChequeDraft, field: ChequeField, value: string): ChequeDraft {
  const edited = draft.read.includes(field) && !draft.edited.includes(field) ? [...draft.edited, field] : draft.edited;
  return { ...draft, [field]: value, edited, unsure: draft.unsure.filter((f) => f !== field) };
}

/** `0004812` becomes `0004813`: one more, keeping the width the number was written in. Not a number: unchanged. */
export function nextNumber(number: string): string {
  const plain = number.trim();
  if (!/^\d+$/.test(plain)) return plain;
  const next = (BigInt(plain) + 1n).toString();
  return next.padStart(plain.length, '0');
}

/** The same day of the next month, or its last day when that month is shorter. Not a date: unchanged. */
export function nextMonth(iso: string): string {
  const date = new Date(`${iso}T00:00:00Z`);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(iso) || Number.isNaN(date.getTime())) return iso;
  const day = date.getUTCDate();
  date.setUTCDate(1);
  date.setUTCMonth(date.getUTCMonth() + 1);
  const last = new Date(Date.UTC(date.getUTCFullYear(), date.getUTCMonth() + 1, 0)).getUTCDate();
  date.setUTCDate(Math.min(day, last));
  return date.toISOString().slice(0, 10);
}

/** "+ Next cheque": same bank, branch, account and drawer; the number one more; due one month later; the amount left to the person. */
export function nextDraft(previous: ChequeDraft, key: string, amount: string = previous.amount): ChequeDraft {
  return { ...emptyDraft(key), bankCode: previous.bankCode, bankName: previous.bankName, branch: previous.branch, account: previous.account, drawerName: previous.drawerName, paymentAccountId: previous.paymentAccountId, number: nextNumber(previous.number), maturityOn: nextMonth(previous.maturityOn), amount };
}

const plainDigits = (value: string) => value.replace(/[\s-]/g, '');
const digitsOnly = (value: string, max: number) => new RegExp(`^\\d{1,${max}}$`).test(plainDigits(value));
const DAY_MS = 86_400_000;
const isoDay = (iso: string): number | null => {
  const time = Date.parse(`${iso}T00:00:00Z`);
  return /^\d{4}-\d{2}-\d{2}$/.test(iso) && !Number.isNaN(time) && new Date(time).toISOString().slice(0, 10) === iso ? time : null;
};

export type ChequeErrors = Partial<Record<ChequeField, string>>;

/** The i18n key of each field's problem (empty when the cheque can be saved), judged against the day it is handed over. */
export function draftErrors(draft: ChequeDraft, currency: Currency, handedOn: string): ChequeErrors {
  const errors: ChequeErrors = {};
  if (!digitsOnly(draft.number, 10)) errors.number = 'hosted.cheques.errors.number';
  if (!digitsOnly(draft.bankCode, 3)) errors.bankCode = 'hosted.cheques.errors.bankCode';
  if (!digitsOnly(draft.branch, 5)) errors.branch = 'hosted.cheques.errors.branch';
  if (!digitsOnly(draft.account, 15)) errors.account = 'hosted.cheques.errors.account';
  const due = isoDay(draft.maturityOn);
  const handed = isoDay(handedOn);
  if (due === null) errors.maturityOn = 'hosted.cheques.errors.maturity';
  else if (handed !== null) {
    const days = Math.round((due - handed) / DAY_MS);
    if (days < -MATURITY_PAST_DAYS || days > MATURITY_FUTURE_DAYS) errors.maturityOn = 'hosted.cheques.errors.maturity';
  }
  const amount = amountError(parseIncomeAmount(draft.amount, currency), currency);
  if (amount) errors.amount = amount.key;
  return errors;
}

export const hasErrors = (errors: ChequeErrors): boolean => Object.keys(errors).length > 0;

/** The cheque as the server takes it: digits only, blanks left out. */
export function toChequeInput(draft: ChequeDraft): ChequeInput {
  const name = draft.drawerName.trim();
  return {
    number: plainDigits(draft.number),
    bankCode: plainDigits(draft.bankCode),
    ...(draft.bankName.trim() ? { bankName: draft.bankName.trim() } : {}),
    branch: plainDigits(draft.branch),
    account: plainDigits(draft.account),
    maturityOn: draft.maturityOn,
    ...(name ? { drawerName: name } : {}),
    ...(draft.imageFileId ? { imageFileId: draft.imageFileId } : {}),
    ...(draft.readId ? { readId: draft.readId } : {}),
  };
}

/** A bundle's request: each cheque with its own amount, all from one client. */
export function toBundleRequest(drafts: readonly ChequeDraft[], currency: Currency, customerId: string, receivedOn: string, receivableIds: readonly string[] = []): ChequeBundleRequest {
  return {
    customerId,
    currency,
    receivedOn,
    ...(receivableIds.length > 0 ? { receivableIds: [...receivableIds] } : {}),
    cheques: drafts.map((draft) => {
      const parsed = parseIncomeAmount(draft.amount, currency);
      if (parsed.kind !== 'ok') throw new Error('toBundleRequest needs validated amounts');
      return { ...toChequeInput(draft), amount: parsed.canonical };
    }),
  };
}

/** The sum of the cheques as a canonical decimal in `currency`; null while any amount is empty or wrong. */
export function chequesTotal(drafts: readonly ChequeDraft[], currency: Currency): string | null {
  let minor = 0;
  for (const draft of drafts) {
    const parsed = parseIncomeAmount(draft.amount, currency);
    if (parsed.kind !== 'ok') return null;
    minor += parsed.minor;
  }
  return drafts.length > 0 ? minorToDecimal(minor, currency) : null;
}

/** Whether any cheque is dated after the day it is handed over. */
export const anyPostDated = (drafts: readonly ChequeDraft[], handedOn: string): boolean => drafts.some((d) => d.maturityOn > handedOn);

/** How many fields the readings filled, and how many of those the person then changed (counts only, never values). */
export const fieldsRead = (drafts: readonly ChequeDraft[]): number => drafts.reduce((n, d) => n + d.read.length, 0);
export const fieldsEdited = (drafts: readonly ChequeDraft[]): number => drafts.reduce((n, d) => n + d.edited.length, 0);

/** MUT-1825: a bank code typed in full (two digits or more) that is not on the Israeli list takes a typed name ("Other bank"). */
export const isUnlistedBank = (code: string): boolean => /^\d{2,3}$/.test(plainDigits(code)) && bankNameOfCode(code, 'en') === null;

/** Whether any cheque carries a typed bank name (a count for analytics, never the name). */
export const anyOtherBank = (drafts: readonly ChequeDraft[]): boolean => drafts.some((d) => d.bankName.trim() !== '');

/** The bank's name beside its code when it is on the Israeli list (ADR-488: other codes are accepted as typed). */
export function bankNameOfCode(code: string, language: Language): string | null {
  const plain = plainDigits(code);
  if (!/^\d{1,3}$/.test(plain)) return null;
  const listed = plain.replace(/^0+(?=\d)/, '').padStart(2, '0');
  const bank = ISRAELI_BANKS.find((b) => b.code === listed);
  return bank ? bank.names[language === 'he' ? 'he' : language === 'en' ? 'en' : 'ar'] : null;
}

/** A cheque already on the books with the same bank, branch, number and account (the duplicate warning; never blocks a save). */
export function isSameCheque(draft: ChequeDraft, recorded: { bankCode: string; branch: string; number: string; account: string }): boolean {
  const strip = (v: string) => plainDigits(v).replace(/^0+(?=\d)/, '');
  return strip(draft.bankCode) === strip(recorded.bankCode) && strip(draft.branch) === strip(recorded.branch) && strip(draft.number) === strip(recorded.number) && plainDigits(draft.account) === plainDigits(recorded.account);
}

/** The i18n key of a server refusal's reason that belongs to a cheque, or null for any other. */
const SERVER_REASONS: Record<string, string> = {
  CHEQUE_NUMBER_INVALID: 'hosted.cheques.errors.number',
  NAME_TOO_LONG: 'hosted.cheques.errors.name',
  BANK_CODE_INVALID: 'hosted.cheques.errors.bankCode',
  BRANCH_INVALID: 'hosted.cheques.errors.branch',
  ACCOUNT_INVALID: 'hosted.cheques.errors.account',
  MATURITY_INVALID: 'hosted.cheques.errors.maturity',
  CHEQUE_IMAGE_NOT_FOUND: 'hosted.cheques.errors.image',
  CHEQUE_METHOD_MISMATCH: 'hosted.cheques.errors.method',
  CHEQUE_DETAILS_REQUIRED: 'hosted.cheques.errors.required',
  CHEQUES_SUM_MISMATCH: 'hosted.cheques.errors.sumMismatch',
  CHEQUE_EXISTS: 'hosted.cheques.errors.exists',
};
export const chequeReasonKey = (reason: string | undefined): string | null => (reason ? SERVER_REASONS[reason] ?? null : null);

/** A cheque the business pays with, as the server takes it: the person it is made out to is `payeeName`, never `drawerName`. */
export function toIssuedInput(draft: ChequeDraft): ChequeInput {
  const input = toChequeInput(draft);
  delete input.drawerName;
  const name = draft.drawerName.trim();
  return { ...input, ...(name ? { payeeName: name } : {}) };
}

/** `cheques[]` of a bill payment: each cheque with its own amount (the server cuts the allocation in this order). */
export function toBillCheques(drafts: readonly ChequeDraft[], currency: Currency): (ChequeInput & { amount: string })[] {
  return drafts.map((draft) => {
    const parsed = parseIncomeAmount(draft.amount, currency);
    if (parsed.kind !== 'ok') throw new Error('toBillCheques needs validated amounts');
    return { ...toIssuedInput(draft), amount: parsed.canonical };
  });
}

/** Whether two names are the same payee once case, spacing and punctuation are set aside (a supplier trades under other names; a clear mismatch only warns). */
export function samePayee(a: string, b: string): boolean {
  const fold = (v: string) => v.toLowerCase().replace(/[\s.,'"״׳\-_()]+/g, '');
  const x = fold(a);
  const y = fold(b);
  return x === '' || y === '' || x === y || x.includes(y) || y.includes(x);
}

/** The payee the cheque names when it differs from the bill's supplier; null when it matches or none was read. */
export function payeeDiffers(draft: Pick<ChequeDraft, 'drawerName' | 'read'>, supplier: string): string | null {
  const name = draft.drawerName.trim();
  return draft.read.includes('drawerName') && name !== '' && !samePayee(name, supplier) ? name : null;
}

/** The amount the cheque says when it is not the amount being paid; null when they agree or either is not an amount. */
export function amountDiffers(draft: Pick<ChequeDraft, 'amount' | 'read'>, paying: string, currency: Currency): string | null {
  if (!draft.read.includes('amount')) return null;
  const said = parseIncomeAmount(draft.amount, currency);
  const pay = parseIncomeAmount(paying, currency);
  return said.kind === 'ok' && pay.kind === 'ok' && said.minor !== pay.minor ? said.canonical : null;
}

/** What is left to pay after the cheques so far (a bill's outstanding less their amounts), as a canonical decimal; null when nothing is left or an amount is not one. */
export function amountLeft(outstanding: string, drafts: readonly ChequeDraft[], currency: Currency): string | null {
  const left = parseIncomeAmount(outstanding, currency);
  if (left.kind !== 'ok') return null;
  let minor = left.minor;
  for (const draft of drafts) {
    const parsed = parseIncomeAmount(draft.amount, currency);
    if (parsed.kind === 'ok') minor -= parsed.minor;
  }
  return minor > 0 ? minorToDecimal(minor, currency) : null;
}

/** An expense paid by one cheque (C1: one per expense): its refusals before the save, or the cheque to send. The cheque's amount is the expense's, so a different one is a refusal here, never a silent change. */
export function checkExpenseCheque(drafts: readonly ChequeDraft[], currency: Currency, amount: string, handedOn: string): { errors: Record<string, ChequeErrors>; block: string | null; cheque: ChequeInput | null } {
  const [draft] = drafts;
  if (!draft) return { errors: {}, block: 'hosted.cheques.errors.none', cheque: null };
  const errors = draftErrors(draft, currency, handedOn);
  if (hasErrors(errors)) return { errors: { [draft.key]: errors }, block: null, cheque: null };
  const said = parseIncomeAmount(draft.amount, currency);
  const paid = parseIncomeAmount(amount, currency);
  if (said.kind === 'ok' && paid.kind === 'ok' && said.minor !== paid.minor) return { errors: {}, block: 'hosted.cheques.errors.sumMismatch', cheque: null };
  return { errors: {}, block: null, cheque: toIssuedInput(draft) };
}

/** MUT-1827: the profile's own bank account a cheque is drawn on: the reader's match, else the same last four digits at the same bank. */
export function matchOwnAccount(accounts: readonly PaymentAccount[] | undefined, draft: Pick<ChequeDraft, 'account' | 'bankCode' | 'paymentAccountId'>): PaymentAccount | undefined {
  const tail = accountTail(draft.account);
  if (!accounts || tail === null) return undefined;
  const bank = draft.bankCode.trim().replace(/^0+/, '');
  return accounts.find((a) => a.id === draft.paymentAccountId || (a.kind === 'BANK' && a.tail === tail && (!a.bankCode || a.bankCode.replace(/^0+/, '') === bank)));
}

/** The last four digits of the account a cheque is drawn on (all the product ever keeps of it, ADR-488); null under four. */
export function accountTail(account: string): string | null {
  const digits = account.replace(/\D/g, '');
  return digits.length >= 4 ? digits.slice(-4) : null;
}

/** "New account": the bank account a cheque is drawn on that the profile does not hold yet, as the server takes it (the last four digits and the bank, never the number). */
export function newAccountBody(draft: Pick<ChequeDraft, 'account' | 'bankCode'>): CreatePaymentAccountRequest | null {
  const tail = accountTail(draft.account);
  if (tail === null) return null;
  const bank = plainDigits(draft.bankCode);
  return { kind: 'BANK', tail, ...(/^\d{1,3}$/.test(bank) ? { bankCode: bank } : {}) };
}

/** The open bills a cheque made out to `payee` may pay: the payee's, in the cheque's currency, oldest first. No payee read: every open bill. */
export function billsForCheque(bills: readonly Bill[], payee: string, currency: Currency): Bill[] {
  const name = payee.trim();
  return bills
    .filter((bill) => bill.currency === currency && bill.status === 'OPEN' && (name === '' || samePayee(name, bill.vendor)))
    .sort((a, b) => a.issueDate.localeCompare(b.issueDate) || a.dueDate.localeCompare(b.dueDate));
}

/** MUT-1647: a photo reading left a required field empty (the AI reading ask's review line shows on such a cheque). */
export function chequeReadGap(draft: ChequeDraft): boolean {
  return draft.source === 'scan' && !draft.failed && REQUIRED_CHEQUE_FIELDS.some((field) => !draft.read.includes(field) && draft[field] === '');
}

/**
 * MUT-1647: the same photo read again (with AI reading now on) fills only what is still empty: whatever the person typed
 * or changed meanwhile stays. A field it fills is marked read, and open while the reader is unsure of it.
 */
export function fillFromReread(current: ChequeDraft, fresh: ChequeDraft): ChequeDraft {
  const next: ChequeDraft = { ...current, read: [...current.read], unsure: current.unsure.filter((field) => !(current[field] === '' && fresh[field] !== '')) };
  for (const field of CHEQUE_FIELDS) {
    if (current[field] !== '' || fresh[field] === '') continue;
    next[field] = fresh[field];
    if (!next.read.includes(field)) next.read.push(field);
    if (fresh.unsure.includes(field)) next.unsure.push(field);
  }
  return next;
}
