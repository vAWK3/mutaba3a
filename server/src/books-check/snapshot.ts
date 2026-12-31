import { numberKeys, numbersOf } from '../expenses/identifiers.js';
import type { ExpensePaperRead } from '../repositories/ports.js';
import { categoryNameKey } from '../expenses/names.js';
import { presetNameKeys } from '../expenses/presets.js';
import { addDays, isIsoDate, todayIn, type IsoDate } from '../dates.js';
import { loadPaymentPairs, type PaymentPairStore } from './payment-pairs.js';
import { form101MissingOf } from './rules/r15-form101-missing.js';
import { prefetchRates, type FxHistoryDeps, type FxPair } from '../fx-history.js';
import { SUPPORTED_CURRENCIES, type Currency } from '../money.js';
import type { BooksCheckSiblingRows, BooksCheckSnapshotRows, ExpenseReceiptRecord, ExpenseRecord, LedgerStore, Organization } from '../repositories/ports.js';
import { isBusinessProfile } from '../personal-profile.js';
import { isProofKind } from '../expenses/backing.js';
import { loadVatAtRisk, type VatAtRiskRates, type VatAtRiskStore } from '../expenses/vat-at-risk-load.js';
import { loadCheques, loadStatements, type ReconcileStore } from './reconcile-load.js';
import { taxIdentityStateOf } from '../tax-identity/service.js';
import { monthsBack } from './rules/r4-no-receipt.js';
import { siblingProfiles } from './siblings.js';
import { WIDEST_BOOKS_CHECK_WINDOW, windowFrom } from './window.js';
import type { SnapBill, SnapExpense, SnapReceipt, Snapshot, SnapSibling } from './types.js';

/**
 * MUT-1060 (plan D2, D6): one profile's rows for a run, turned into the engine's pure `Snapshot`, with the FX rates the
 * run needs fetched first (MUT-1093, within a budget: what isn't in hand by then is skipped, never guessed).
 */

/** Expenses and receipts of the last 13 months (copies and pairs a year apart are still the same year's books). */
export const SNAPSHOT_MONTHS = 13;
/** Receipts created in the last 400 days (13 months and change). */
const RECEIPT_DAYS = 400;
const DAY_MS = 86_400_000;
const TIME = /^([01]\d|2[0-3]):[0-5]\d$/;
const MINOR = /^\d{1,15}$/;

const supported = (c: string | null | undefined): Currency | null => (c && (SUPPORTED_CURRENCIES as readonly string[]).includes(c) ? (c as Currency) : null);
const minor = (v: string | null | undefined): bigint | null => (v && MINOR.test(v) ? BigInt(v) : null);
const text = (v: string | null | undefined): string | null => (v && v.trim() ? v.trim() : null);

export type ReceiptFields = Pick<SnapReceipt, 'date' | 'time' | 'totalMinor' | 'currency' | 'vendorName' | 'registrationNo' | 'documentNumber' | 'numbers' | 'vatMinor' | 'vatRateBasisPoints'>;

/** A receipt's fields, `approved ?? suggested`, any source; a blank or malformed field is unknown (plan D2). MUT-1219: the views read them the same way. */
export function receiptFieldsOf(r: Pick<ExpenseReceiptRecord, 'approved' | 'suggested'> & { documentKind?: ExpenseReceiptRecord['documentKind'] }): ReceiptFields {
  const a = r.approved;
  const s = r.suggested;
  const date = a?.occurredOn ?? s?.date?.value ?? null;
  const time = s?.time?.value ?? null;
  const vat = s?.vatMinor?.value ?? null;
  return {
    date: date && isIsoDate(date) ? date : null,
    time: time && TIME.test(time) ? time : null,
    totalMinor: minor(a?.amountMinor ?? s?.totalMinor?.value),
    currency: supported(a?.currency ?? s?.currency?.value),
    vendorName: text(a ? a.vendor : s?.vendorName?.value),
    registrationNo: text(s?.registrationNo?.value),
    documentNumber: text(s?.documentNumber?.value),
    numbers: numbersOf(s, r.documentKind),
    vatMinor: minor(vat),
    vatRateBasisPoints: s?.vatRateBasisPoints?.value ?? null,
  };
}

export function snapReceipt(r: ExpenseReceiptRecord): SnapReceipt {
  return {
    id: r.id,
    version: r.version,
    filingStatus: r.filingStatus === 'TO_REVIEW' ? 'TO_REVIEW' : 'FILED',
    expenseId: r.expenseId,
    billId: r.billId ?? null,
    receivedOn: r.receivedOn,
    createdAt: r.createdAt.toISOString(),
    contentSha256: r.contentSha256 ?? null,
    documentKind: r.documentKind ?? null,
    ...(r.suggested?.transfer ? { transfer: true } : {}),
    ...receiptFieldsOf(r),
  };
}

/** An expense as the engine reads it, with the ids of the live READY receipts on it. */
export function snapExpense(e: ExpenseRecord, receiptIds: readonly string[]): SnapExpense {
  return {
    id: e.id,
    version: e.version,
    occurredOn: e.occurredOn,
    occurredTime: e.occurredTime ?? null,
    amountMinor: e.amountMinor,
    currency: e.currency,
    vendor: e.vendor,
    vendorId: e.vendorId,
    categoryId: e.categoryId,
    notes: e.notes,
    vatTreatment: e.vatTreatment,
    billPosted: Boolean(e.billPaymentId),
    receiptWaived: e.receiptWaived ?? false,
    receiptIds: [...receiptIds].sort(),
    createdAt: e.createdAt.toISOString(),
    paidWith: e.paidWith ?? null,
    paymentAccountId: e.paymentAccountId ?? null,
    statementConfirmIds: [e.statementConfirmId, e.statementLinkConfirmId].filter((id): id is string => typeof id === 'string'),
  };
}

/** MUT-1364 (R8): one sibling's rows as the engine reads them, narrowed to this profile's (currency, amount) buckets and, MUT-2764, the expenses `numbered` by one of its numbers. */
export function snapSibling(rows: BooksCheckSiblingRows, buckets: ReadonlySet<string>, numbered: readonly ExpensePaperRead[] = [], onTheirs: readonly ExpensePaperRead[] = []): SnapSibling {
  const found = new Set(numbered.map((p) => p.expenseId));
  const onExpense = new Map<string, string[]>();
  for (const r of rows.receiptsOnExpenses) onExpense.set(r.expenseId, [...(onExpense.get(r.expenseId) ?? []), r.id]);
  return {
    profileId: rows.organizationId,
    receipts: rows.receipts.map(snapReceipt),
    expenses: rows.expenses.filter((e) => found.has(e.id) || buckets.has(`${e.currency}|${e.amountMinor}`)).map((e) => snapExpense(e, onExpense.get(e.id) ?? [])),
    ...(onTheirs.length ? { papers: onTheirs.filter((p) => p.organizationId === rows.organizationId).map((p) => ({ expenseId: p.expenseId, numbers: numbersOf(p.suggested, p.documentKind) })) } : {}),
  };
}

/**
 * MUT-1364 (R8, ADR-502): the rows of the person's other profiles that can match this snapshot's: files with one of its
 * hashes and expenses in its (currency, amount) buckets, in the same window. One read for every sibling together.
 */
export async function loadSiblings(store: { booksCheck: Pick<LedgerStore['booksCheck'], 'siblingRows'>; expenseReceipts: Pick<LedgerStore['expenseReceipts'], 'papersCarrying' | 'papersOnExpenses'>; organizations: Pick<LedgerStore['organizations'], 'listOwnedBy'> }, organization: Organization, snapshot: Snapshot, bounds: ReturnType<typeof boundsFor>): Promise<SnapSibling[]> {
  const siblings = await siblingProfiles(store, organization);
  if (siblings.length === 0) return [];
  const hashes = [...new Set(snapshot.receipts.flatMap((r) => (r.contentSha256 && r.billId === null ? [r.contentSha256] : [])))].sort();
  const open = snapshot.expenses.filter((e) => !e.billPosted);
  const buckets = new Set(open.map((e) => `${e.currency}|${e.amountMinor}`));
  const amounts = [...new Set(open.map((e) => e.amountMinor))].sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));
  const ids = siblings.map((s) => s.id);
  // MUT-2764: the other profiles' papers that carry one of this profile's numbers, whatever their amounts.
  const onExpense = new Set(open.map((e) => e.id));
  const keys = numberKeys(snapshot.receipts.flatMap((r) => (r.expenseId && onExpense.has(r.expenseId) ? (r.numbers ?? []) : [])));
  const numbered = keys.length ? await store.expenseReceipts.papersCarrying(ids, keys) : [];
  if (hashes.length === 0 && amounts.length === 0) return [];
  const rows = await store.booksCheck.siblingRows(ids, { hashes, amounts, expenseIds: [...new Set(numbered.map((p) => p.expenseId))], bounds });
  const theirs = rows.flatMap((r) => r.expenses.map((e) => e.id));
  const onTheirs = theirs.length ? await store.expenseReceipts.papersOnExpenses(ids, theirs) : [];
  return rows.map((r) => snapSibling(r, buckets, numbered, onTheirs));
}

/** A business profile (R4, R7's VAT): personal-profile.ts's rule, re-exported where the Books check always read it. */
export { isBusinessProfile };

export function boundsFor(today: IsoDate, now: Date) {
  const expensesFrom = monthsBack(today, SNAPSHOT_MONTHS);
  return { expensesFrom, conversionsFrom: addDays(expensesFrom, -3), receiptsCreatedSince: new Date(now.getTime() - RECEIPT_DAYS * DAY_MS) };
}

/** R5's window reaches 10 days before a receipt's day (match.ts); the expense window must cover the oldest To-review receipt's. */
const RECEIPT_WINDOW_DAYS = 10;

/**
 * The expense window starts at the earlier of 13 months back and the oldest To-review receipt's day minus 10 days
 * (a backlog of old invoices still finds the expenses they were filed onto); conversions follow, 3 days earlier.
 */
export function widenBounds(bounds: ReturnType<typeof boundsFor>, receipts: ReadonlyArray<Pick<SnapReceipt, 'filingStatus' | 'date' | 'receivedOn'>>) {
  let oldest: IsoDate | null = null;
  for (const r of receipts) {
    if (r.filingStatus !== 'TO_REVIEW') continue;
    const day = (r.date ?? r.receivedOn) as IsoDate;
    if (isIsoDate(day) && (oldest === null || day < oldest)) oldest = day;
  }
  if (oldest === null) return bounds;
  const from = addDays(oldest, -RECEIPT_WINDOW_DAYS);
  if (from >= bounds.expensesFrom) return bounds;
  return { ...bounds, expensesFrom: from, conversionsFrom: addDays(from, -3) };
}

/** The pure snapshot from the rows (no FX yet): exported so the fixtures and the real-data check build it the same way. */
export function snapshotFromRows(organization: Organization, rows: BooksCheckSnapshotRows, today: IsoDate, dismissals: ReadonlyArray<{ subjectKey: string; dataFingerprint: string }>, taxIdentityOpen = false, paidWithSince: IsoDate | null = null, needsReceiptIds: ReadonlySet<string> = new Set()): Snapshot {
  const receipts = rows.receipts.map(snapReceipt);
  const receiptIdsByExpense = new Map<string, string[]>();
  for (const r of receipts) if (r.expenseId) receiptIdsByExpense.set(r.expenseId, [...(receiptIdsByExpense.get(r.expenseId) ?? []), r.id]);
  const expenses: SnapExpense[] = rows.expenses.map((e) => snapExpense(e, receiptIdsByExpense.get(e.id) ?? []));
  // MUT-1422 (R12): a bill has proof of payment when a receipt on it is one, by the one rule (expenses/backing.ts, MUT-2040).
  const proofByBill = new Set(receipts.filter((r) => r.billId !== null && isProofKind(r.documentKind)).map((r) => r.billId!));
  const bills: SnapBill[] = isBusinessProfile(organization)
    ? rows.bills.map((b) => ({ id: b.id, vendor: b.vendor, currency: b.currency, grossMinor: b.grossMinor, dueOn: b.dueDate, status: b.status, paidOn: b.lastPaidOn, hasProof: proofByBill.has(b.id) }))
    : [];
  return {
    organizationId: organization.id,
    business: isBusinessProfile(organization),
    taxIdentityOpen,
    today,
    receipts,
    expenses,
    conversions: rows.conversions.map((c) => ({ id: c.id, version: c.version, occurredOn: c.occurredOn, amountMinor: c.amountMinor, currency: c.currency, toAmountMinor: c.toAmountMinor, toCurrency: c.toCurrency })),
    vendors: rows.vendors,
    bills,
    writtenOff: rows.writtenOff.map((w) => ({ id: w.id, version: w.version, currency: w.currency, amountMinor: w.writtenOffMinor, writtenOffOn: w.writtenOffOn, taxInvoiceNumber: w.taxInvoiceNumber, customerName: w.customerName })),
    form101Missing: [],
    paidWithSince,
    needsReceiptIds,
    fxRates: new Map(),
    dismissals: new Map(dismissals.map((d) => [d.subjectKey, d.dataFingerprint])),
    siblings: [],
  };
}

/**
 * The FX pairs a run needs: each To-review receipt's day (its printed date, else its upload day), from its currency
 * into every other currency of the expenses it could match (live, no receipt, not posted by a bill).
 */
export function fxPairsNeeded(snapshot: Snapshot): FxPair[] {
  const targets = [...new Set(snapshot.expenses.filter((e) => e.receiptIds.length === 0 && !e.billPosted).map((e) => supported(e.currency)).filter((c): c is Currency => c !== null))].sort();
  const pairs = new Map<string, FxPair>();
  for (const r of snapshot.receipts) {
    if (r.filingStatus !== 'TO_REVIEW' || r.totalMinor === null || !r.currency) continue;
    const from = r.currency as Currency;
    const date = r.date ?? r.receivedOn;
    for (const to of targets) if (to !== from) pairs.set(`${date}|${from}|${to}`, { date, from, to });
  }
  return [...pairs.values()];
}

/** MUT-1409 (R9): CLIENT_IDENTITY on and the business profile's type is still Later or unasked (the state /v1/me shows). */
async function taxIdentityOpenOf(taxIdentities: Pick<LedgerStore['taxIdentities'], 'statesOf'> | null, organization: Organization): Promise<boolean> {
  if (!taxIdentities || !isBusinessProfile(organization)) return false;
  const state = (await taxIdentities.statesOf([organization.id])).get(organization.id);
  return taxIdentityStateOf(state) !== 'ANSWERED';
}

/**
 * MUT-1903 (R15) and MUT-1575 (R16): where payroll's rows are read (beneath the guard; the route checked access). `form101`
 * is null while FORM_101 is off: R15 stays dark, R16 (PAYROLL on) still runs.
 */
export interface Form101Source {
  payroll: Pick<LedgerStore['payroll'], 'listEmployees' | 'salariesWithoutPayslip'>;
  form101: Pick<LedgerStore['form101'], 'acceptedYears'> | null;
}

async function salaryNoPayslipFor(source: Form101Source | null, organization: Organization, today: IsoDate): Promise<ReadonlySet<string>> {
  if (!source || !isBusinessProfile(organization)) return new Set();
  const rows = await source.payroll.salariesWithoutPayslip(organization.id, { from: windowFrom(today, WIDEST_BOOKS_CHECK_WINDOW), to: today });
  return new Set(rows.map((r) => r.id));
}

async function form101MissingFor(source: Form101Source | null, organization: Organization, today: IsoDate) {
  if (!source?.form101 || !isBusinessProfile(organization)) return [];
  const [employees, accepted] = await Promise.all([source.payroll.listEmployees(organization.id), source.form101.acceptedYears(organization.id)]);
  return form101MissingOf(employees, accepted, today);
}

/** MUT-1795 (R17): where the VAT at risk is read; null while VAT_AT_RISK_ENABLED is off (R17 stays dark). */
export interface VatAtRiskSource {
  store: VatAtRiskStore;
  rates: VatAtRiskRates;
}

/**
 * MUT-1804: where the reconciliation reads. `on` = BOOKS_RECONCILE_ENABLED: R18–R21 read the statements; R13 reads the
 * cheques either way. Null = neither (tests, the signed-out portal).
 */
export interface ReconcileSource {
  store: ReconcileStore;
  on: boolean;
}

async function reconcileParts(source: ReconcileSource | null, organization: Organization, from: IsoDate): Promise<Pick<Snapshot, 'cheques' | 'reconcile' | 'statementRows' | 'coverage'>> {
  if (!source || !isBusinessProfile(organization)) return { cheques: [], reconcile: false, statementRows: [], coverage: [] };
  const cheques = await loadCheques(source.store, organization.id, from);
  if (!source.on) return { cheques, reconcile: false, statementRows: [], coverage: [] };
  const { rows, coverage } = await loadStatements(source.store, organization.id, from);
  return { cheques, reconcile: true, statementRows: rows, coverage };
}

/** MUT-1284 (R22–R26): the books' dry run, beneath the guard; null while GENERAL_LEDGER is off. */
export type LedgerSource = Pick<LedgerStore['generalLedger'], 'audit' | 'sync'>;

export interface LoadedSnapshot {
  snapshot: Snapshot;
  fxSkipped: number;
}

async function salaryCategoriesOf(store: { expenseCategories: Pick<LedgerStore['expenseCategories'], 'list'> }, organizationId: string): Promise<ReadonlySet<string>> {
  const keys = new Set(presetNameKeys('salaries'));
  const categories = await store.expenseCategories.list(organizationId, { includeArchived: true });
  return new Set(categories.filter((c) => keys.has(categoryNameKey(c.name))).map((c) => c.id));
}

/** Reads the profile, then fetches its FX pairs (when `fx` is given) before the engine runs. */
export async function loadSnapshot(store: { booksCheck: LedgerStore['booksCheck']; expenseReceipts: Pick<LedgerStore['expenseReceipts'], 'papersCarrying' | 'papersOnExpenses'>; expenses: Pick<LedgerStore['expenses'], 'needsReceiptIds'>; organizations: Pick<LedgerStore['organizations'], 'listOwnedBy'>; expenseCategories: Pick<LedgerStore['expenseCategories'], 'list'> }, organization: Organization, now: Date, fx: FxHistoryDeps | null, taxIdentities: Pick<LedgerStore['taxIdentities'], 'statesOf'> | null = null, paidWithSince: IsoDate | null = null, writeOff = false, form101: Form101Source | null = null, vatAtRisk: VatAtRiskSource | null = null, reconcile: ReconcileSource | null = null, ledger: LedgerSource | null = null, paymentPairs: PaymentPairStore | null = null): Promise<LoadedSnapshot> {
  const today = todayIn(organization.timezone, now);
  const bounds = { ...boundsFor(today, now), withWrittenOff: writeOff };
  const [first, dismissals] = await Promise.all([store.booksCheck.snapshot(organization.id, bounds), store.booksCheck.dismissals(organization.id)]);
  const wider = widenBounds(bounds, first.receipts.map(snapReceipt));
  const rows = wider === bounds ? first : await store.booksCheck.snapshot(organization.id, wider);
  // MUT-1651 (D2): R4's rows are Needs receipt's own query, over the widest window (MUT-1654).
  const needsReceiptIds = isBusinessProfile(organization) ? new Set(await store.expenses.needsReceiptIds(organization.id, { from: windowFrom(today, WIDEST_BOOKS_CHECK_WINDOW), to: today })) : new Set<string>();
  const own = snapshotFromRows(organization, rows, today, dismissals, await taxIdentityOpenOf(taxIdentities, organization), paidWithSince, needsReceiptIds);
  // MUT-1576: a salary transfer may be days after its salary, so its search is by category.
  const salaryCategoryIds = own.receipts.some((r) => r.transfer && r.filingStatus === 'TO_REVIEW') ? await salaryCategoriesOf(store, organization.id) : new Set<string>();
  const snapshot = { ...own, salaryExpenseIds: new Set(own.expenses.filter((e) => e.categoryId !== null && salaryCategoryIds.has(e.categoryId)).map((e) => e.id)), siblings: await loadSiblings(store, organization, own, wider), form101Missing: await form101MissingFor(form101, organization, today), salaryNoPayslipIds: await salaryNoPayslipFor(form101, organization, today), vatAtRisk: vatAtRisk ? await loadVatAtRisk(vatAtRisk.store, vatAtRisk.rates, organization, now) : null, ledger: ledger ? await ledger.audit(organization.id) : null, paymentPairs: await loadPaymentPairs(paymentPairs, organization, windowFrom(today, WIDEST_BOOKS_CHECK_WINDOW), today, own.dismissals), ...(await reconcileParts(reconcile, organization, windowFrom(today, WIDEST_BOOKS_CHECK_WINDOW))) };
  const pairs = fxPairsNeeded(snapshot);
  if (!fx || pairs.length === 0) return { snapshot, fxSkipped: fx ? 0 : pairs.length };
  const { rates, missing } = await prefetchRates(fx, pairs);
  const fxRates = new Map<string, number>();
  for (const [key, rate] of rates) fxRates.set(key, Number(rate.rate));
  return { snapshot: { ...snapshot, fxRates }, fxSkipped: missing.length };
}
