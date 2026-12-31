import { exponentOfCode } from '../../../money.js';
import { CARD_DEAL_TYPES } from '../../../repositories/ports.js';
import type { IssuedCardDetails, IssuedDocumentRecord, PaymentMethod } from '../../../repositories/ports.js';
import { roundHalfUpDiv } from '../../../vat.js';
import { STATUTORY_DOC_TYPES, type DealerType, type IssuedDocType } from '../../../issuing/types.js';
import { HOME_COUNTRY } from '../../../issuing/export.js';
import { ilStatutoryCode as statutoryCode } from '../documents.js';
import { customerAccount, customerKeyOf, RETAINED, WALK_IN_NAME, type BookAccount } from './accounts.js';
import { encodeLine, FieldOverflowError, isoDate } from './format.js';
import { buildJournal, type Journal, type JournalEntry, type JournalRefund, type UniformFileExpense } from './journal.js';
import { renderRecord, type FieldValue, type RecordCode } from './layout.js';
import { linesOfDocument } from '../../../issuing/payment-lines.js';
import { legalDocumentOf } from '../../../issuing/legal-amounts.js';
import { countryName } from '../../../issuing/pdf/model.js';

/** An amount in `currency`'s minor units as the file's two implied decimals (JOD's third rounded half up). */
function twoDecimals(minor: bigint, currency: string): bigint {
  const exponent = exponentOfCode(currency);
  return exponent === 2 ? minor : roundHalfUpDiv(minor, 10n ** BigInt(exponent - 2));
}

/**
 * MUT-569 (ADR-272): issued documents → the uniform file (מבנה אחיד 1.31): INI.TXT and BKMVDATA.TXT. Pure: the route
 * reads the documents and passes the clock and the primary id in.
 *
 * - BKMVDATA: A100, then per document its C100, its D110 lines (305, 320, 330) and its D120 payment (320, 400; D4),
 *   then (with `books`) the B100 journal, one B110 account per account the journal and the documents use, one M100
 *   item per distinct line, then Z900. Record numbers run from 1; Z900 counts every record, itself included.
 * - INI: A000, then one summary line per record type present (spec §2.5 table: B100/B110/C100/D110/D120/M100;
 *   A100 and Z900 are counted in A000 1002, not summarised).
 * - MUT-1155: the simulator's structure checks want B110 and M100. M100 is the item catalog the D110 lines point to
 *   through 1259, with sold goods as outgoings and credited goods as incomings (services move no stock).
 * - MUT-1156 (ADR-397): with `books`, the journal (journal.ts) is written as B100, A000 1013 = 2 (double entry) and 1014 = 1
 *   (balanced per transaction), and each B110 carries its opening balance (history before the range; income and expense
 *   accounts count from 1 January, earlier years sit in retained earnings) and the range's debit and credit totals.
 *   Without `books` (a closed profile's archive, D7) the file holds the documents only: 1013 = 0, customer B110 at zero.
 * - Amounts are agorot; a C100's or a credit note's amounts are positive (the type carries the meaning), a discount is
 *   negative (spec §2.4 יב). D110 1265 is the unit price before VAT and 1266 its discount, so every line adds up.
 * - Times are Israel time; text goes through `toFileText` (format.ts).
 */

const CONSTANT = '&OF1.31&';
const MULTI_YEAR_SOFTWARE = 2;
const NO_BOOKKEEPING = 0;
const DOUBLE_ENTRY = 2;
const BALANCE_PER_TRANSACTION = 1;
const LANGUAGE_HEBREW = 0;
const CHARSET_ISO_8859_8 = 1;
const COMPRESSION = 'ZIP';
const LEADING_CURRENCY = 'ILS';
const NO_BRANCHES = 0;
const UNIT = 'יחידה';
/** D110 1263: a delivery note's line names its own unit (MUT-2143); every other line is a unit. */
const unitOf = (line: { unit?: string | null }) => (line.unit?.trim() ? line.unit.trim() : UNIT);
const BP = 10_000n;
const MILLI = 1_000n;
const SKU_WIDTH = 20;
const TRANSACTION_SERVICE = 1;
const TRANSACTION_SALE = 2;
/** D120 1306: 1 cash, 2 cheque, 3 credit card, 4 bank transfer, 9 other (MUT-1481). */
const PAYMENT_CODES = { CASH: 1, BANK: 4, CHEQUE: 2, CARD: 3, OTHER: 9 } as const satisfies Record<PaymentMethod, number>;
/** D120 1306 for the withholding-tax line (MUT-2306, ADR-713): 1.31 has no code of its own for ניכוי במקור, so "other". */
const WITHHOLDING_PAYMENT_CODE = 9;
/** D120 1313, the clearing company (spec 1.31): 1 Isracard, 2 Cal, 3 Diners, 4 American Express, 6 Leumi Card (Max). */
const CARD_COMPANY_CODES: ReadonlyArray<[RegExp, number]> = [
  [/isracard|ישראכרט|إسراكارد/i, 1],
  [/\bcal\b|כאל|كال/i, 2],
  [/diners|דיינרס|داينرز/i, 3],
  [/amex|american express|אמריקן|أمريكان/i, 4],
  [/leumi|\bmax\b|לאומי|מקס|ماكس/i, 6],
];
/** D120 1315: 1 regular, 2 instalments, 3 credit, 4 deferred, 5 other (spec 1.31); a regular deal when none was said. */
const cardDealCode = (dealType: IssuedCardDetails['dealType']): number => (dealType ? CARD_DEAL_TYPES.indexOf(dealType) + 1 : 1);

export type UniformFileDocument = Pick<
  IssuedDocumentRecord,
  | 'id' | 'docType' | 'number' | 'documentDate' | 'issuedAt' | 'subtotalMinor' | 'discountMinor' | 'netMinor'
  | 'vatRateBasisPoints' | 'vatMinor' | 'grossMinor' | 'customerId' | 'customer' | 'originalId' | 'paymentDetails' | 'lines' | 'paymentLines' | 'paymentId'
> &
  // MUT-1322 (ADR-705): a 320/400's withholding tax (absent on documents built by hand and before it).
  Partial<Pick<IssuedDocumentRecord, 'withheldMinor'>> &
  // MUT-1176: the paired device that issued it (absent on documents built by hand and before it).
  Partial<Pick<IssuedDocumentRecord, 'device'>> &
  // MUT-1867 (MUT-667): a foreign-currency document's frozen shekel figures (absent on documents built by hand).
  Partial<Pick<IssuedDocumentRecord, 'currency' | 'baseCurrency' | 'fxRate' | 'netBaseMinor' | 'vatBaseMinor' | 'grossBaseMinor'>> & {
  /** MUT-1156: a credit note's refund, whose money went back. */
  refundId?: string | null;
  /** MUT-1867: set by `legalDocumentOf` on a foreign-currency document: its own currency and gross (C100 1217/1218). */
  foreign?: { currency: string; grossMinor: bigint };
};

/**
 * MUT-1867 (MUT-667, ADR-544, T9): the file speaks shekels. A foreign-currency document is written with its frozen
 * shekel figures (`legalDocumentOf`), and its own total and currency go in C100 1217/1218.
 */
export function inShekels(doc: UniformFileDocument): UniformFileDocument {
  if (doc.docType === 'DELIVERY_NOTE') return withoutAmounts(doc);
  if (!doc.currency || !doc.baseCurrency) return doc;
  return legalDocumentOf(doc as UniformFileDocument & { currency: string; lines: UniformFileDocument['lines'] });
}

/**
 * MUT-2143 (ADR-639): "delivery notes and return notes are managed in the software but carry no amounts" (Tax Authority,
 * 1.31 outputs): a delivery note goes in as C100 200 and D110 lines with every amount 0, whatever prices it printed.
 * Every writer (C100, D110, the documents report, the journal) reads the document through here, so none can leak one.
 */
export function withoutAmounts(doc: UniformFileDocument): UniformFileDocument {
  const rest: UniformFileDocument = { ...doc };
  delete rest.foreign;
  return {
    ...rest,
    subtotalMinor: 0n, discountMinor: 0n, netMinor: 0n, vatRateBasisPoints: 0, vatMinor: 0n, grossMinor: 0n,
    netBaseMinor: null, vatBaseMinor: null, grossBaseMinor: null, baseCurrency: null, fxRate: null,
    lines: doc.lines.map((l) => ({ ...l, unitPriceMinor: 0n, discountMinor: 0n, netMinor: 0n, pricesIncludeVat: false, vatRateBasisPoints: 0, vatMinor: 0n, netBaseMinor: null })),
    withheldMinor: 0n,
  };
}

export interface UniformFileSoftware {
  /** A000 1006: the registration certificate's number (8 digits; zeros until MUT-567). */
  registrationNumber: string;
  name: string;
  version: string;
  /** A000 1009/1010: the registering software house (Narabnd Studio Ltd, MUT-700; from config). */
  houseVatId: string;
  houseName: string;
}

/** What config supplies (the rest is the product's own name and the issuing core's version). */
export type UniformFileHouse = Pick<UniformFileSoftware, 'registrationNumber' | 'houseVatId' | 'houseName'>;
/** Placeholders only: config (Terraform software_house_*, uniform_file_registration_number) supplies the real values. */
export const UNIFORM_FILE_HOUSE_PLACEHOLDER: UniformFileHouse = { registrationNumber: '00000000', houseVatId: '000000000', houseName: 'MTB3A' };

/** MUT-1156: what the journal needs beyond the range's documents. */
export interface UniformFileBooks {
  expenses: readonly UniformFileExpense[];
  /** Category id → name. */
  categories: ReadonlyMap<string, string>;
  /** Everything dated before the range (opening balances). */
  historyDocuments: readonly UniformFileDocument[];
  historyExpenses: readonly UniformFileExpense[];
  /** Tax invoices (ids) whose Owed is settled: they post income (journal.ts). */
  settled: ReadonlySet<string>;
  refunds: ReadonlyMap<string, JournalRefund>;
}

export interface UniformFileInput {
  issuer: { vatId: string; legalName: string; address: string | null; city: string | null; dealerType: DealerType };
  /** The documents dated in the range, with their lines. */
  documents: readonly UniformFileDocument[];
  /** A credit note's tax invoice (it may be dated before the range): id → type and number. */
  originals: ReadonlyMap<string, { docType: IssuedDocType; number: number }>;
  range: { from: string; to: string };
  producedAt: Date;
  /** A000 1004 / A100 1103 / Z900 1153: 15 random digits, one per export (spec appendix 5, note 2). */
  primaryId: string;
  software: UniformFileSoftware;
  /** MUT-1156: set = the bookkeeping module (B100); absent = documents only. */
  books?: UniformFileBooks | null | undefined;
}

/** An expense or entry the file can't hold (an amount over its field's 12 digits of shekels). */
export class BooksTooLargeError extends Error {}

/** A document the file can't hold (an amount over its field's 12 digits of shekels): named, so the route can say which. */
export class DocumentTooLargeError extends Error {
  constructor(readonly docType: IssuedDocType, readonly number: number) {
    super(`uniform file: ${docType} ${number} has an amount too large for the file`);
  }
}

export interface UniformFileTypeTotal {
  docType: IssuedDocType;
  count: number;
  grossMinor: bigint;
}

export interface UniformFile {
  /** `OPENFRMT/<first 8 VAT digits>.<YY>/<MMDDhhmm>` (spec §2.2). */
  folder: string;
  ini: Uint8Array;
  bkmv: Uint8Array;
  /** Every BKMVDATA record, A100 and Z900 included. */
  totalRecords: number;
  /** Records per type, BKMVDATA's order (the production summary, appendix 4). */
  recordCounts: { code: RecordCode; count: number }[];
  /** The documents report (§2.6 b): every type MTB3A issues, by code, zero where none. */
  byType: UniformFileTypeTotal[];
  /** MUT-1156: the trial balance (§2.6 a); absent without `books`. */
  trialBalance?: TrialBalance;
}

export interface TrialBalanceRow {
  key: string;
  name: string;
  group: string;
  /** Signed: a debit balance is positive, a credit balance negative. */
  opening: bigint;
  debit: bigint;
  credit: bigint;
  closing: bigint;
}

export interface TrialBalance {
  rows: TrialBalanceRow[];
  debit: bigint;
  credit: bigint;
  transactions: number;
  /** Expenses in another currency, left out of the journal. */
  foreignExpenses: number;
}

interface IsraelTime {
  date: string;
  time: string;
  yy: string;
  mmddhhmm: string;
}

const ISRAEL_CLOCK = new Intl.DateTimeFormat('en-CA', {
  timeZone: 'Asia/Jerusalem',
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  hourCycle: 'h23',
});

export function israelTime(at: Date): IsraelTime {
  const parts = Object.fromEntries(ISRAEL_CLOCK.formatToParts(at).map((p) => [p.type, p.value]));
  const { year = '', month = '', day = '', hour = '', minute = '' } = parts;
  return { date: `${year}${month}${day}`, time: `${hour}${minute}`, yy: year.slice(-2), mmddhhmm: `${month}${day}${hour}${minute}` };
}

export const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() ? value : null);
const nineDigits = (value: unknown): string | null => (typeof value === 'string' && /^\d{9}$/.test(value) ? value : null);
/** MUT-1853 (Q5): the customer's Israeli number only; a client abroad's (`country` on the snapshot, not IL) is never reported. */
export const homeTaxId = (customer: Record<string, unknown>): string | null => (customer['country'] && customer['country'] !== HOME_COUNTRY ? null : nineDigits(customer['taxId']));

export const customerKey = (doc: UniformFileDocument): string => customerKeyOf(doc.customerId);

const ceilDiv = (n: bigint, d: bigint) => (n + d - 1n) / d;

type DocumentLine = UniformFileDocument['lines'][number];

export interface CatalogItem {
  sku: string;
  name: string;
  /** Hundredths of a unit (M100's two implied decimals). */
  inHundredths: bigint;
  outHundredths: bigint;
}

/** FNV-1a, 32 bits: a short internal SKU that stays the same for the same line text across exports. */
function fnv1a(text: string): string {
  let hash = 0x811c9dc5;
  for (let i = 0; i < text.length; i++) {
    hash ^= text.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(16).padStart(8, '0');
}

export const itemKey = (line: DocumentLine) => `${line.kind}|${line.description.trim()}`;

/** The M100 catalog as documents arrive: SKUs are given in order of first appearance (the order documents are written in). */
export class CatalogBuilder {
  readonly items = new Map<string, CatalogItem>();
  readonly #taken = new Set<string>();

  add(doc: UniformFileDocument): void {
    if (doc.docType === 'RECEIPT') return;
    for (const line of doc.lines) {
      const key = itemKey(line);
      let item = this.items.get(key);
      if (!item) {
        const base = `${line.kind === 'GOODS' ? 'G' : 'S'}${fnv1a(key)}`;
        let sku = base;
        for (let n = 2; this.#taken.has(sku); n++) sku = `${base}-${n}`.slice(0, SKU_WIDTH);
        this.#taken.add(sku);
        item = { sku, name: line.description.trim(), inHundredths: 0n, outHundredths: 0n };
        this.items.set(key, item);
      }
      // Stock moves only for goods on documents that deliver or take them back; a payment request is not a sale.
      // MUT-2143: a delivery note's goods move with the tax invoice that follows (counting both would move them twice;
      // open with the accountant on MUT-2148).
      if (line.kind !== 'GOODS' || doc.docType === 'PAYMENT_REQUEST' || doc.docType === 'DELIVERY_NOTE') continue;
      const hundredths = roundHalfUpDiv(line.quantityMilli, 10n);
      if (doc.docType === 'CREDIT_NOTE') item.inHundredths += hundredths;
      else item.outHundredths += hundredths;
    }
  }
}

/** One M100 item per distinct line (kind + description); D110 1259 carries its SKU (spec 1455: unique). */
function buildCatalog(documents: readonly UniformFileDocument[]): Map<string, CatalogItem> {
  const catalog = new CatalogBuilder();
  for (const doc of documents) catalog.add(doc);
  return catalog.items;
}

export interface CustomerAccount {
  name: string;
  address: string | null;
  taxId: string | null;
}

export const customerAccountOf = (doc: UniformFileDocument): CustomerAccount => ({ name: text(doc.customer.name) ?? WALK_IN_NAME, address: text(doc.customer.address), taxId: homeTaxId(doc.customer) });

/** True when `doc` is later than `seen` (documentDate, then issuedAt; a tie keeps the first). */
export const isLaterDocument = (doc: Pick<UniformFileDocument, 'documentDate' | 'issuedAt'>, seen: Pick<UniformFileDocument, 'documentDate' | 'issuedAt'>): boolean =>
  doc.documentDate > seen.documentDate || (doc.documentDate === seen.documentDate && doc.issuedAt > seen.issuedAt);

/** One B110 per customer key, named and addressed as on the latest document that uses it. */
function buildAccounts(documents: readonly UniformFileDocument[]): Map<string, CustomerAccount> {
  const latest = new Map<string, UniformFileDocument>();
  for (const doc of documents) {
    const key = customerKey(doc);
    const seen = latest.get(key);
    if (!seen || isLaterDocument(doc, seen)) latest.set(key, doc);
  }
  return new Map([...latest].map(([key, doc]) => [key, customerAccountOf(doc)]));
}

/** The line's unit price before VAT, and the discount that makes quantity × price − discount its net, to the agora. */
function lineFigures(line: UniformFileDocument['lines'][number]): { unitMinor: bigint; discountMinor: bigint } {
  // Rounded up: quantity × price then never falls below the net, and the spare agora lands in the discount (1266).
  const unitMinor = line.pricesIncludeVat ? ceilDiv(line.unitPriceMinor * BP, BP + BigInt(line.vatRateBasisPoints)) : line.unitPriceMinor;
  const before = roundHalfUpDiv(line.quantityMilli * unitMinor, MILLI);
  return { unitMinor, discountMinor: before > line.netMinor ? before - line.netMinor : 0n };
}

export interface AccountRow {
  account: BookAccount;
  address: string | null;
  taxId: string | null;
  opening: bigint;
  debit: bigint;
  credit: bigint;
}

export const signedOf = (side: 'D' | 'C', minor: bigint) => (side === 'D' ? minor : -minor);

/**
 * The accounts B110 holds and the journal B100 writes (MUT-1156). Without `books` only the documents' customers, at
 * zero. With it: the range's journal, and each account's opening balance from the history before the range; income and
 * expense accounts open from 1 January of the range's year, and what they held in earlier years sits in retained earnings.
 */
function bookkeeping(input: UniformFileInput, documents: readonly UniformFileDocument[]): { journal: Journal; rows: AccountRow[]; trial: TrialBalance | undefined } {
  const books = input.books ?? null;
  const shared = { dealerType: input.issuer.dealerType, originals: input.originals, categories: books?.categories ?? new Map<string, string>(), settled: books?.settled ?? new Set<string>(), refunds: books?.refunds ?? new Map<string, JournalRefund>() };
  const journal = buildJournal({ ...shared, documents: books ? documents : [], expenses: books?.expenses ?? [] });
  const historyDocuments = (books?.historyDocuments ?? []).map(inShekels);
  const history = buildJournal({ ...shared, documents: historyDocuments, expenses: books?.historyExpenses ?? [] });
  const customers = buildAccounts([...historyDocuments, ...documents]);
  const rangeCustomers = new Set(documents.map(customerKey));

  const yearStart = `${input.range.from.slice(0, 4)}-01-01`;
  const opening = new Map<string, bigint>();
  for (const entry of history.entries) {
    for (const line of entry.lines) {
      const key = history.accounts.get(line.account)?.pnl && entry.date < yearStart ? RETAINED.key : line.account;
      opening.set(key, (opening.get(key) ?? 0n) + signedOf(line.side, line.minor));
    }
  }
  const moved = new Map<string, { debit: bigint; credit: bigint }>();
  for (const entry of journal.entries) {
    for (const line of entry.lines) {
      const total = moved.get(line.account) ?? { debit: 0n, credit: 0n };
      if (line.side === 'D') total.debit += line.minor;
      else total.credit += line.minor;
      moved.set(line.account, total);
    }
  }
  const { rows, trial } = accountRows({
    rangeCustomers, moved, opening, fixed: new Map<string, BookAccount>([...history.accounts, ...journal.accounts, [RETAINED.key, RETAINED]]), customers,
    trialOf: books ? { entries: journal.entries.length, foreignExpenses: journal.foreignExpenses } : null,
  });
  return { journal, rows, trial };
}

/**
 * B110's rows (one per account the file uses, by key) and, with `trialOf`, the trial balance. `fixed` are the book
 * accounts, `customers` the latest name and address per customer key.
 */
export function accountRows(input: {
  rangeCustomers: ReadonlySet<string>;
  moved: ReadonlyMap<string, { debit: bigint; credit: bigint }>;
  opening: ReadonlyMap<string, bigint>;
  fixed: ReadonlyMap<string, BookAccount>;
  customers: ReadonlyMap<string, CustomerAccount>;
  trialOf: { entries: number; foreignExpenses: number } | null;
}): { rows: AccountRow[]; trial: TrialBalance | undefined } {
  const { rangeCustomers, moved, opening, fixed, customers, trialOf } = input;
  const keys = new Set<string>([...rangeCustomers, ...moved.keys(), ...[...opening].filter(([, v]) => v !== 0n).map(([k]) => k)]);
  const rows = [...keys]
    .sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))
    .map((key): AccountRow => {
      const customer = fixed.has(key) ? undefined : customers.get(key);
      const account = fixed.get(key) ?? customerAccount(key, customer?.name ?? WALK_IN_NAME);
      const total = moved.get(key) ?? { debit: 0n, credit: 0n };
      return { account, address: customer?.address ?? null, taxId: customer?.taxId ?? null, opening: opening.get(key) ?? 0n, debit: total.debit, credit: total.credit };
    });
  const trial = trialOf
    ? {
        rows: rows
          .map((r) => ({ key: r.account.key, name: r.account.name, group: r.account.group.code, opening: r.opening, debit: r.debit, credit: r.credit, closing: r.opening + r.debit - r.credit }))
          .sort((a, b) => (a.group < b.group ? -1 : a.group > b.group ? 1 : a.key < b.key ? -1 : a.key > b.key ? 1 : 0)),
        debit: rows.reduce((s, r) => s + r.debit, 0n),
        credit: rows.reduce((s, r) => s + r.credit, 0n),
        transactions: trialOf.entries,
        foreignExpenses: trialOf.foreignExpenses,
      }
    : undefined;
  return { rows, trial };
}

const BATCH_NONE = 0;
const DEBIT = 1;
const CREDIT = 2;

/** One journal entry's B100 lines; `index` is the entry's number in the file (1353), from 1. */
export function writeJournalEntry(out: RecordSink, entry: JournalEntry, index: number, vat: string): void {
  const entered = israelTime(entry.enteredAt).date;
  const date = isoDate(entry.date);
  entry.lines.forEach((line, row) => {
    out.add(
      'B100',
      {
        1350: 'B100', 1352: vat, 1353: index, 1354: row + 1, 1355: BATCH_NONE, 1356: entry.label,
        1357: entry.ref.number, 1358: entry.ref.type, 1359: entry.base?.number, 1360: entry.base?.type ?? 0,
        1361: entry.details, 1362: date, 1363: date, 1364: line.account, 1366: line.side === 'D' ? DEBIT : CREDIT,
        1368: line.minor, 1375: entered,
      },
      1351,
    );
  });
}

function writeJournal(out: RecordSink, journal: Journal, vat: string): void {
  journal.entries.forEach((entry: JournalEntry, index) => writeJournalEntry(out, entry, index + 1, vat));
}

/** What a record is written to: it numbers the record itself (the field named by `numberField`). */
export interface RecordSink {
  add(code: RecordCode, values: Record<number, FieldValue>, numberField: number): void;
}

class Writer implements RecordSink {
  readonly lines: string[] = [];
  readonly counts = new Map<RecordCode, number>();

  add(code: RecordCode, values: Record<number, FieldValue>, numberField: number): void {
    this.lines.push(renderRecord(code, { ...values, [numberField]: this.lines.length + 1 }));
    this.counts.set(code, (this.counts.get(code) ?? 0) + 1);
  }
}

export function writeDocument(out: RecordSink, doc: UniformFileDocument, input: { issuer: { vatId: string }; originals: UniformFileInput['originals'] }, catalog: ReadonlyMap<string, CatalogItem>): void {
  const vat = input.issuer.vatId;
  const type = statutoryCode(doc.docType);
  const number = String(doc.number);
  const issued = israelTime(doc.issuedAt);
  const date = isoDate(doc.documentDate);
  // MUT-1481: line 0 is the payment the header dates (paymentDetails mirrors it).
  const paymentLines = linesOfDocument(doc);
  const payment = paymentLines[0] ?? null;
  const country = text(doc.customer['country']);
  const abroad = country && country !== 'IL' ? country : null;
  out.add(
    'C100',
    {
      1200: 'C100', 1202: vat, 1203: type, 1204: number, 1205: issued.date, 1206: issued.time,
      1207: text(doc.customer.name) ?? WALK_IN_NAME, 1208: text(doc.customer.address), 1215: homeTaxId(doc.customer),
      1216: payment ? isoDate(payment.receivedOn) : null,
      // MUT-1867 (MUT-1866): a client abroad: the country's name (Hebrew) and ISO code.
      ...(abroad ? { 1212: countryName(abroad, 'he'), 1213: abroad } : {}),
      // MUT-1867 (MUT-667): a foreign-currency document's own total (two implied decimals) and its ISO code; the shekel
      // fields below hold the frozen shekel figures. [unverified against the 1.31 PDF: the simulator run is the proof]
      ...(doc.foreign ? { 1217: twoDecimals(doc.foreign.grossMinor, doc.foreign.currency), 1218: doc.foreign.currency } : {}),
      // MUT-1322 (ADR-705): 1224 is the withholding tax (סכום הניכוי במקור); 1223 stays the document's gross. D120 lists the
      // money and then the withholding as its own line (MUT-2306, ADR-713), so the receipt lines add up to 1223.
      1219: doc.subtotalMinor, 1220: -doc.discountMinor, 1221: doc.netMinor, 1222: doc.vatMinor, 1223: doc.grossMinor, 1224: doc.withheldMinor ?? 0n,
      // MUT-1176: the user who produced it is the paired device, when one did; a person's document leaves it empty, as before.
      1233: doc.device ? `POS-${doc.device.number}` : '',
      // MUT-1925: no allocation number here; 1.31 has no field for it (see the C100 note in layout.ts).
      1225: customerKey(doc), 1230: date,
    },
    1201,
  );
  if (doc.docType !== 'RECEIPT') {
    const base = doc.docType === 'CREDIT_NOTE' && doc.originalId ? input.originals.get(doc.originalId) : undefined;
    for (const line of doc.lines) {
      const { unitMinor, discountMinor } = lineFigures(line);
      out.add(
        'D110',
        {
          1250: 'D110', 1252: vat, 1253: type, 1254: number, 1255: line.index,
          1256: base ? statutoryCode(base.docType) : null, 1257: base ? String(base.number) : null,
          1258: line.kind === 'GOODS' ? TRANSACTION_SALE : TRANSACTION_SERVICE, 1259: catalog.get(itemKey(line))?.sku, 1260: line.description, 1263: unitOf(line),
          1264: line.quantityMilli, 1265: unitMinor, 1266: -discountMinor, 1267: line.netMinor, 1268: line.vatRateBasisPoints,
          1272: date,
        },
        1251,
      );
    }
  }
  // MUT-1481 (L6): one D120 per payment line, numbered from 1 (1305), each for its own amount (1312). Change on cash is
  // never money in: only the line's amount is written. BKMVDATA's C100 totals are the document's, unchanged.
  for (const line of paymentLines) {
    out.add(
      'D120',
      {
        1300: 'D120', 1302: vat, 1303: type, 1304: number, 1305: line.index + 1, 1306: PAYMENT_CODES[line.method],
        // MUT-1443 (ADR-493): a cheque's bank, branch, account and number, and its own date (1311) instead of the payment's.
        ...(line.cheque ? { 1307: line.cheque.bankCode, 1308: line.cheque.branch, 1309: line.cheque.account, 1310: line.cheque.number } : {}),
        1311: isoDate(line.cheque?.maturityOn ?? line.receivedOn), 1312: line.amountMinor,
        // MUT-1481 (MUT-1273): a card's clearing company (when its issuer is one the spec codes), its name, a regular deal.
        ...(line.method === 'CARD' ? { 1313: cardCompanyCode(line.cardIssuer), 1314: line.cardIssuer ?? undefined, 1315: cardDealCode(doc.paymentDetails?.card?.dealType) } : {}),
        1322: date,
      },
      1301,
    );
  }
  // MUT-2306 (ADR-713): what the client withheld at source settles the rest of the document, so it is a receipt line of its
  // own, 1306 "other" (9), after the money: the D120 lines then add up to 1223, the Tax Authority simulator's totals check
  // for a 400 (2026-12-19). C100 1224 still names the withholding; the journal and the reports read the money lines only.
  const withheld = doc.withheldMinor ?? 0n;
  if (withheld > 0n) {
    const last = paymentLines.at(-1);
    out.add(
      'D120',
      {
        1300: 'D120', 1302: vat, 1303: type, 1304: number, 1305: (last ? last.index + 1 : 0) + 1, 1306: WITHHOLDING_PAYMENT_CODE,
        1311: isoDate(last?.receivedOn ?? doc.documentDate), 1312: withheld, 1322: date,
      },
      1301,
    );
  }
}

function cardCompanyCode(issuer: string | null): number | undefined {
  if (!issuer) return undefined;
  return CARD_COMPANY_CODES.find(([pattern]) => pattern.test(issuer))?.[1];
}

export const byCodeThenNumber = (a: UniformFileDocument, b: UniformFileDocument) =>
  statutoryCode(a.docType) - statutoryCode(b.docType) || a.number - b.number;

/** Every record ends in CR LF, the last one too (spec §2.4 ט). Byte arrays only (no Node Buffer: see encodeLine). */
export function crlf(records: string[]): Uint8Array {
  const lines = records.map(encodeLine);
  const out = new Uint8Array(lines.reduce((n, l) => n + l.length + 2, 0));
  let at = 0;
  for (const line of lines) {
    out.set(line, at);
    out[at + line.length] = 0x0d;
    out[at + line.length + 1] = 0x0a;
    at += line.length + 2;
  }
  return out;
}

export function writeOpening(out: RecordSink, vat: string, primaryId: string): void {
  out.add('A100', { 1100: 'A100', 1102: vat, 1103: primaryId, 1104: CONSTANT }, 1101);
}

export function writeClosing(out: RecordSink, vat: string, primaryId: string, totalRecords: number): void {
  out.add('Z900', { 1150: 'Z900', 1152: vat, 1153: primaryId, 1154: CONSTANT, 1155: totalRecords }, 1151);
}

export function writeAccountRow(out: RecordSink, vat: string, row: AccountRow): void {
  out.add(
    'B110',
    {
      1400: 'B110', 1402: vat, 1403: row.account.key, 1404: row.account.name, 1405: row.account.group.code, 1406: row.account.group.name,
      1407: row.address, 1414: row.opening, 1415: row.debit, 1416: row.credit, 1417: row.account.form6111, 1419: row.taxId,
    },
    1401,
  );
}

export function writeCatalogItem(out: RecordSink, vat: string, item: CatalogItem): void {
  out.add(
    'M100',
    { 1450: 'M100', 1452: vat, 1455: item.sku, 1456: item.name, 1459: UNIT, 1460: 0n, 1461: item.inHundredths, 1462: item.outHundredths },
    1451,
  );
}

/** INI.TXT's records: A000, then one summary line per record type present (A100 and Z900 are counted in A000 1002). */
export function iniRecords(args: {
  input: Pick<UniformFileInput, 'issuer' | 'software' | 'primaryId' | 'range'> & { books?: object | null | undefined };
  folder: string;
  produced: { date: string; time: string };
  totalRecords: number;
  counts: ReadonlyMap<RecordCode, number>;
}): string[] {
  const { input, folder, produced, totalRecords, counts } = args;
  const { issuer, software, primaryId } = input;
  const a000 = renderRecord('A000', {
    1000: 'A000', 1002: totalRecords, 1003: issuer.vatId, 1004: primaryId, 1005: CONSTANT,
    1006: software.registrationNumber, 1007: software.name, 1008: software.version, 1009: software.houseVatId, 1010: software.houseName,
    1011: MULTI_YEAR_SOFTWARE, 1012: folder.replace(/\//g, '\\'), 1013: input.books ? DOUBLE_ENTRY : NO_BOOKKEEPING, 1014: input.books ? BALANCE_PER_TRANSACTION : 0,
    1015: issuer.dealerType === 'COMPANY' ? issuer.vatId : null,
    1018: issuer.legalName, 1019: issuer.address, 1021: issuer.city,
    1024: isoDate(input.range.from), 1025: isoDate(input.range.to), 1026: produced.date, 1027: produced.time,
    1028: LANGUAGE_HEBREW, 1029: CHARSET_ISO_8859_8, 1030: COMPRESSION, 1032: LEADING_CURRENCY, 1034: NO_BRANCHES,
  });
  const summaryCodes: RecordCode[] = ['B100', 'B110', 'C100', 'D110', 'D120', 'M100'];
  return [a000, ...summaryCodes.filter((c) => counts.has(c)).map((c) => renderRecord('INI_SUMMARY', { 1050: c, 1051: counts.get(c) }))];
}

/** The file's folder inside the zip (spec §2.2). */
export const folderOf = (vatId: string, produced: { yy: string; mmddhhmm: string }) => `OPENFRMT/${vatId.slice(0, 8)}.${produced.yy}/${produced.mmddhhmm}`;

export function buildUniformFile(input: UniformFileInput): UniformFile {
  const { issuer, primaryId } = input;
  const produced = israelTime(input.producedAt);
  const folder = folderOf(issuer.vatId, produced);
  const documents = [...input.documents].map(inShekels).sort(byCodeThenNumber);
  const catalog = buildCatalog(documents);

  const out = new Writer();
  writeOpening(out, issuer.vatId, primaryId);
  for (const doc of documents) {
    try {
      writeDocument(out, doc, input, catalog);
    } catch (err) {
      if (err instanceof FieldOverflowError) throw new DocumentTooLargeError(doc.docType, doc.number);
      throw err;
    }
  }
  const { journal, rows, trial } = bookkeeping(input, documents);
  try {
    writeJournal(out, journal, issuer.vatId);
  } catch (err) {
    if (err instanceof FieldOverflowError) throw new BooksTooLargeError(err.message);
    throw err;
  }
  for (const row of rows) writeAccountRow(out, issuer.vatId, row);
  for (const item of catalog.values()) writeCatalogItem(out, issuer.vatId, item);
  const totalRecords = out.lines.length + 1;
  writeClosing(out, issuer.vatId, primaryId, totalRecords);

  const ini = iniRecords({ input, folder, produced, totalRecords, counts: out.counts });

  const byType = STATUTORY_DOC_TYPES.map((docType) => {
    const ofType = documents.filter((d) => d.docType === docType);
    return { docType, count: ofType.length, grossMinor: ofType.reduce((s, d) => s + d.grossMinor, 0n) };
  })
    // §2.6 b: every type the software issues, with zero where none.
    .sort((a, b) => statutoryCode(a.docType) - statutoryCode(b.docType));

  return {
    folder,
    ini: crlf(ini),
    bkmv: crlf(out.lines),
    totalRecords,
    recordCounts: [...out.counts].map(([code, count]) => ({ code, count })),
    byType,
    ...(trial ? { trialBalance: trial } : {}),
  };
}
