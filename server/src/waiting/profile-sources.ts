import { billOutstanding } from '../bills/state.js';
import type { Finding } from '../books-check/types.js';
import { DEFAULT_BOOKS_CHECK_WINDOW, filterByWindow } from '../books-check/window.js';
import { ownerInviteStateOf } from '../co-owner-invites.js';
import { addDays } from '../dates.js';
import { isClientsToDo, lastNewsAt, toSign } from '../document-requests/client-side.js';
import { mayApprove } from '../expenses/approval.js';
import { DUE_SOON_DAYS, monthNotClosed, pickHomePeriod } from '../home/rules.js';
import { customerNames } from '../home/sources/issuing.js';
import { monthsBefore, type DueItem } from '../issuing/documents-due.js';
import { documentNumberLabel } from '../issuing/labels.js';
import { rulesOf } from '../jurisdictions/index.js';
import type { PeriodView } from '../reminders/period-view.js';
import type { ExpenseRecord, LedgerStore, NeedsReceiptItem, PaymentRecord } from '../repositories/ports.js';
import { countReview, listReview } from '../review/merge.js';
import { REVIEW_SOURCES_REGISTRY } from '../review/sources/index.js';
import { invoiceSource } from '../review/sources/income-invoices.js';
import type { ReviewSource } from '../review/types.js';
import { IN_SIDE, LIST_LIMIT as INTAKE_LIMIT } from '../routes/cheque-intake.js';
import { APPROVAL_QUEUE_LIMIT } from '../home/sources/firm.js';
import { stepFindings } from '../books/steps.js';
import { statementSource } from '../review/sources/bank-statements.js';
import { form101Items } from './form-101.js';
import { EMPTY, found, item, OLDER_MONTHS, SECTION_ITEMS, WAITING_ITEMS, WAITING_READ, type ProfileWaitingContext as Ctx, type WaitingItem, type WaitingPeriod, type WaitingSource } from './types.js';

/**
 * MUT-2542: what waits on a person on one profile. Each source keeps the rule of the list it stands for (the count Home, a
 * tab or a page shows today), and is closed to a role that can't open that list.
 */
const works = (ctx: Ctx) => ctx.business && ctx.role !== 'SUBMITTER';
const owns = (ctx: Ctx) => ctx.business && ctx.owner;
const all = { limit: WAITING_READ, cursor: null };

const expenseFacts = (e: ExpenseRecord): Partial<WaitingItem> => ({ party: e.vendor ?? e.title, amountMinor: e.amountMinor.toString(), currency: e.currency, at: e.createdAt.toISOString() });
const periodFacts = (p: PeriodView): WaitingPeriod => ({ key: p.key, kind: p.kind, year: p.year, firstMonth: p.firstMonth, lastMonth: p.lastMonth });

/** A part of To review: the same rows and counts, from the adapters it names (`review/sources`). */
const reviewPart = (id: 'review' | 'invoice_copy' | 'statements', sources: readonly ReviewSource[]): WaitingSource<Ctx> => ({
  id,
  filter: 'CHECK',
  open: (ctx) => ctx.review !== null && ctx.role !== 'SUBMITTER',
  async find(ctx) {
    const [counts, page] = await Promise.all([countReview(ctx.review!, sources), listReview(ctx.review!, { filter: {}, limit: WAITING_ITEMS, cursor: null }, sources)]);
    return {
      count: counts.total,
      // `review:<adapter>:<id>` as before; an invoice copy is `invoice_copy:<id>` and opens the same record.
      items: page.items.map((i) => item({ id: id === 'review' ? `review:${i.id}` : `${id}:${i.opens.id}`, action: 'CHECK', opens: { kind: 'REVIEW_ITEM', id: i.id, params: { source: i.source, kind: i.kind, direction: i.direction } }, party: i.read.party, amountMinor: i.read.amountMinor, currency: i.read.currency, at: i.arrivedAt, count: i.rows })),
    };
  },
});

const toReview = reviewPart('review', REVIEW_SOURCES_REGISTRY.filter((s) => s !== invoiceSource));
const toReviewWithoutStatements = reviewPart('review', REVIEW_SOURCES_REGISTRY.filter((s) => s !== invoiceSource && s !== statementSource));
/** MUT-2817: with `books=1` statements stand apart from To review; without it (phones in use) they stay inside it. */
const review: WaitingSource<Ctx> = { ...toReview, find: (ctx) => (ctx.books ? toReviewWithoutStatements : toReview).find(ctx) };
const statementPart = reviewPart('statements', [statementSource]);
const statements: WaitingSource<Ctx> = { ...statementPart, open: (ctx) => ctx.books === true && statementPart.open(ctx) };
/** MUT-2523: invoice copies from another program, apart from the rest of To review: the phone shows them under Documents. */
const invoiceCopies = reviewPart('invoice_copy', [invoiceSource]);

/** An expense the person sent that came back with a reason: theirs to fix and send again. */
const sentBack: WaitingSource<Ctx> = {
  id: 'sent_back',
  filter: 'CHECK',
  open: (ctx) => ctx.business && ctx.role === 'SUBMITTER',
  async find(ctx) {
    const { items } = await ctx.store.expenses.list(ctx.organization.id, { approval: 'REJECTED', createdByUserId: ctx.userId }, all);
    return found(items.map((e) => item({ id: `sent_back:${e.id}`, action: 'FIX', opens: { kind: 'EXPENSE', id: e.id }, ...expenseFacts(e), note: e.rejectionReason ?? null })));
  },
};

const chequeIntake: WaitingSource<Ctx> = {
  id: 'cheque_intake',
  filter: 'CHECK',
  open: (ctx) => works(ctx) && ctx.flags.cheques,
  async find(ctx) {
    const rows = await ctx.store.chequeIntakes.listPending(ctx.organization.id, { classifiedAs: IN_SIDE }, INTAKE_LIMIT);
    const names = await customerNames(ctx, [...new Set(rows.flatMap((r) => (r.customerId ? [r.customerId] : [])))]);
    return found(
      rows.map((r) => {
        const { drawerName, number, amountMinor, currency, date } = r.fields;
        return item({ id: `cheque_intake:${r.id}`, action: 'CHECK', opens: { kind: 'CHEQUE_INTAKE', id: r.id }, party: (r.customerId ? names.get(r.customerId) : undefined) ?? drawerName?.value ?? null, number: number?.value ?? null, amountMinor: amountMinor?.value ?? null, currency: currency?.value ?? null, dueOn: date?.value ?? null, at: r.createdAt.toISOString() });
      }),
    );
  },
};

const form101: WaitingSource<Ctx> = {
  id: 'form_101',
  filter: 'CHECK',
  open: (ctx) => owns(ctx) && ctx.on.form101,
  async find(ctx) {
    return found(await form101Items(ctx.store, await ctx.store.form101.listQueue(ctx.organization.id, { limit: WAITING_READ }), null));
  },
};

/** MUT-2767: how many paid bills the count opens to find their expense; past it a bill counts on its own. */
const BILLS_READ = 50;

/**
 * MUT-2767: the findings that say again what another list on the page counts: a receipt to review (R3), an expense with no
 * receipt (R4), the two that may belong together (R5), a bill past its day (R11), and a paid bill whose expense is in Needs
 * receipt (R12). Every other finding is a thing of its own.
 */
async function countedElsewhere(ctx: Ctx, findings: readonly Finding[]): Promise<number> {
  const again = new Set<Finding['rule']>([...(ctx.review ? (['R3'] as const) : []), ...(works(ctx) ? (['R4', 'R5', 'R11', 'R17'] as const) : [])]);
  const paidBills = works(ctx) ? findings.filter((f) => f.rule === 'R12').slice(0, BILLS_READ) : [];
  if (paidBills.length === 0) return findings.filter((f) => again.has(f.rule)).length;
  const waiting = new Set(await ctx.reads.needsReceiptIds());
  const listed = await Promise.all(
    paidBills.map(async (f) => (await ctx.store.bills.allocationsOfBill(ctx.organization.id, String(f.actionArgs['billId']))).some(({ allocation }) => allocation.expenseId !== null && waiting.has(allocation.expenseId))),
  );
  return findings.filter((f) => again.has(f.rule)).length + listed.filter(Boolean).length;
}

const booksCheck: WaitingSource<Ctx> = {
  id: 'books_check',
  filter: 'CHECK',
  // MUT-2678: a person's own profile has a books check too.
  open: (ctx) => ctx.role !== 'SUBMITTER' && ctx.flags.booksCheck,
  async find(ctx) {
    const latest = await ctx.store.booksCheck.latest(ctx.organization.id);
    // MUT-2817: with `books=1` the number is the month pages' own: every month, without what another step counts.
    const findings = !latest ? [] : ctx.books ? stepFindings(latest.findings, { review: ctx.review !== null, needsReceipt: works(ctx) }) : filterByWindow(latest.findings, ctx.today, DEFAULT_BOOKS_CHECK_WINDOW);
    const count = findings.length;
    return count === 0 ? EMPTY : { count, elsewhere: await countedElsewhere(ctx, findings), items: [item({ id: 'books_check:latest', action: 'OPEN', opens: { kind: 'BOOKS_CHECK', id: 'latest' }, count })] };
  },
};

const expenseApproval: WaitingSource<Ctx> = {
  id: 'expense_approval',
  filter: 'APPROVE',
  open: (ctx) => ctx.business && mayApprove(ctx.role),
  async find(ctx) {
    return found((await ctx.reads.pendingExpenses()).map((e) => item({ id: `expense_approval:${e.id}`, action: 'APPROVE', opens: { kind: 'EXPENSE', id: e.id }, ...expenseFacts(e) })));
  },
};

/** MUT-834: the main owner asks this co-owner to take the profile over. */
const handover: WaitingSource<Ctx> = {
  id: 'handover',
  filter: 'APPROVE',
  open: (ctx) => owns(ctx) && ctx.on.ownerInvites,
  async find(ctx) {
    const mine = (await ctx.store.ownerInvites.listFor([ctx.organization.id])).filter((i) => i.kind === 'HANDOVER' && i.targetUserId === ctx.userId && ownerInviteStateOf(i, ctx.now) === 'pending');
    const from = await Promise.all(mine.map((i) => (i.invitedByUserId ? ctx.store.users.getById(i.invitedByUserId) : null)));
    return found(mine.map((i, n) => item({ id: `handover:${i.id}`, action: 'OPEN', opens: { kind: 'HANDOVER', id: i.id }, party: from[n]?.displayName ?? null, dueOn: i.expiresAt.toISOString().slice(0, 10) })));
  },
};

/** The request names the person, whatever profile is open; shown where they own the profile, as on Home. */
const accountantRequest: WaitingSource<Ctx> = {
  id: 'accountant_request',
  filter: 'APPROVE',
  open: (ctx) => ctx.owner && ctx.flags.accountantRequests,
  async find(ctx) {
    const rows = await ctx.store.accountantRequests.listPendingForTarget({ userId: ctx.userId, email: ctx.userEmail, at: ctx.now });
    const from = await Promise.all(rows.map((r) => ctx.store.users.getById(r.accountantUserId)));
    return found(rows.map((r, n) => item({ id: `accountant_request:${r.id}`, action: 'OPEN', opens: { kind: 'ACCOUNTANT_REQUEST', id: r.id }, party: from[n]?.displayName ?? null, at: (r.resentAt ?? r.createdAt).toISOString() })));
  },
};

/** A draft someone else prepared for the owners (the bell's `budget_ready` rule). */
const budget: WaitingSource<Ctx> = {
  id: 'budget',
  filter: 'APPROVE',
  open: (ctx) => owns(ctx) && ctx.on.budget,
  async find(ctx) {
    const rows = (await ctx.store.budgets.list(ctx.organization.id)).filter((b) => b.status === 'DRAFT' && b.preparedByUserId !== null && b.preparedByUserId !== ctx.userId);
    const by = await Promise.all(rows.map((b) => ctx.store.users.getById(b.preparedByUserId!)));
    return found(rows.map((b, n) => item({ id: `budget:${b.id}`, action: 'OPEN', opens: { kind: 'BUDGET', id: b.id, params: { year: String(b.fiscalYear) } }, party: by[n]?.displayName ?? null, at: b.createdAt.toISOString() })));
  },
};

/** MUT-2687: what an accountant's office asks the owners for, on a business or a person's own profile. */
const documentRequest: WaitingSource<Ctx> = {
  id: 'document_request',
  filter: 'DOCUMENTS',
  open: (ctx) => ctx.owner && Boolean(ctx.clientRequests),
  async find(ctx) {
    const rows = await ctx.clientRequests!(ctx.organization.id, ctx.now);
    return found(rows.map(({ row, officeName }) => item({ id: `document_request:${row.id}`, action: 'OPEN', opens: { kind: 'DOCUMENT_REQUEST', id: row.id, params: { kind: toSign(row) ? 'SIGN' : 'UPLOAD' } }, party: officeName, dueOn: row.dueOn, at: lastNewsAt(row).toISOString(), count: row.snapshot.items.filter(isClientsToDo).length })));
  },
};

/** The period Home shows, while it is the owner's to send (home/sources/period.ts `vatPeriodCards`). */
const vatPeriod: WaitingSource<Ctx> = {
  id: 'vat_period',
  filter: 'DOCUMENTS',
  open: owns,
  async find(ctx) {
    const { block } = await ctx.shared.periods();
    const picked = block ? pickHomePeriod(block.previous, block.current, ctx.today) : null;
    if (!picked || ['CLIENT_DONE', 'CONFIRMED', 'MORE_NEEDED'].includes(picked.period.state ?? '')) return EMPTY;
    const { period, closing } = picked;
    return found([item({ id: `vat_period:${period.key}`, action: 'OPEN', opens: { kind: 'VAT_PERIOD', id: period.key }, dueOn: closing ? period.end : period.dueDate, count: period.counts.toFile, period: periodFacts(period) })]);
  },
};

const periodRequest: WaitingSource<Ctx> = {
  id: 'period_request',
  filter: 'DOCUMENTS',
  open: owns,
  async find(ctx) {
    const { block } = await ctx.shared.periods();
    const asked = [block?.previous, block?.current].filter((p): p is PeriodView => !!p && p.state === 'MORE_NEEDED');
    return found(asked.map((p) => item({ id: `period_request:${p.key}`, action: 'OPEN', opens: { kind: 'VAT_PERIOD', id: p.key }, note: p.note, count: p.missingCount, dueOn: p.dueDate, period: periodFacts(p) })));
  },
};

type DueSource = 'to_issue' | 'to_attach';
const oldestFirst = (a: DueItem, b: DueItem) => a.date.localeCompare(b.date) || a.entry.id.localeCompare(b.entry.id);

async function dueRows(ctx: Ctx, id: DueSource, items: readonly DueItem[], repeats: ReadonlyArray<{ customerId: string; date: string; scheduleId: string }>): Promise<WaitingItem[]> {
  const names = await ctx.store.customers.namesOf(ctx.organization.id, [...new Set([...items.flatMap((i) => (i.customerId ? [i.customerId] : [])), ...repeats.map((r) => r.customerId)])]);
  return [
    ...items.map((i) =>
      item({
        id: `${id}:${i.entry.id}${i.shareOf ? `:${i.shareOf}` : ''}`,
        action: id === 'to_issue' ? 'INVOICE' : 'ATTACH',
        opens: { kind: 'DUE_ENTRY', id: i.entry.id, params: { entry: i.entry.kind === 'receivable' ? 'owed' : 'received', docType: i.kind, ...(i.shareOf ? { shareOf: i.shareOf } : {}) } },
        party: (i.customerId ? names.get(i.customerId) : undefined) ?? null,
        number: i.entry.number,
        amountMinor: i.amountMinor.toString(),
        currency: i.currency,
        at: `${i.date}T00:00:00.000Z`,
      }),
    ),
    ...repeats.map((r) => item({ id: `${id}:${r.scheduleId}:${r.date}`, action: 'INVOICE', opens: { kind: 'DUE_ENTRY', id: r.scheduleId, params: { entry: 'repeat', date: r.date } }, party: names.get(r.customerId) ?? null, dueOn: r.date })),
  ];
}

const openDue = (ctx: Ctx, id: DueSource) => ctx.business && ctx.canIssue && (ctx.organization.issuesInvoicesElsewhere === true) === (id === 'to_attach');
const readDue = (ctx: Ctx, id: DueSource) => Promise.all([ctx.shared.toIssue(), id === 'to_issue' ? ctx.shared.repeatDue() : Promise.resolve([])]);

/** To issue and To attach are one list with two names: which one it is follows where the business issues. */
const dueEntries = (id: DueSource): WaitingSource<Ctx> => ({
  id,
  filter: 'DOCUMENTS',
  open: (ctx) => openDue(ctx, id),
  async find(ctx) {
    const [{ items }, repeats] = await readDue(ctx, id);
    const rows = await dueRows(ctx, id, [...items].sort(oldestFirst).slice(0, WAITING_ITEMS), repeats);
    return { count: items.length + repeats.length, items: rows.slice(0, WAITING_ITEMS) };
  },
});

/** MUT-2572: a quote whose latest round the customer asked to change, with their words. A new round, a yes, an invoice or closing it takes it off. */
const quoteChangesAsked: WaitingSource<Ctx> = {
  id: 'quote_changes_asked',
  filter: 'DOCUMENTS',
  open: (ctx) => ctx.business && ctx.canIssue && ctx.on.quoteAccept && ctx.organization.issuesInvoicesElsewhere !== true,
  async find(ctx) {
    const { items } = await ctx.store.issuing.quotePlace(ctx.organization.id, { state: 'changes_asked', today: ctx.today }, all);
    if (items.length === 0) return EMPTY;
    const asked = await ctx.store.quoteLinks.changeRequestsOf(ctx.organization.id, items.map((q) => q.id));
    return found(items.map((q) => {
      const last = asked.get(q.id)?.at(-1);
      return item({ id: `quote_changes_asked:${q.id}`, action: 'ANSWER', opens: { kind: 'DOCUMENT', id: q.id }, party: typeof q.customer.name === 'string' ? q.customer.name : null, number: documentNumberLabel(q.docType, q.number), amountMinor: q.grossMinor.toString(), currency: q.currency, at: last?.createdAt.toISOString() ?? null, note: last?.note ?? null });
    }));
  },
};

/** A quote the customer said yes to and no document was issued from. MUT-2545: past its date too, since a yes doesn't expire; it leaves when it is invoiced or closed. */
const quoteAccepted: WaitingSource<Ctx> = {
  id: 'quote_accepted',
  filter: 'DOCUMENTS',
  open: (ctx) => ctx.business && ctx.canIssue && ctx.on.quoteAccept && ctx.organization.issuesInvoicesElsewhere !== true,
  async find(ctx) {
    const pages = await Promise.all((['open', 'expired'] as const).map((quoteState) => ctx.store.issuing.list(ctx.organization.id, { docType: 'QUOTE', status: { quoteState, accepted: true, today: ctx.today } }, all)));
    const items = pages.flatMap((p) => p.items);
    if (items.length === 0) return EMPTY;
    const accepted = await ctx.store.quoteLinks.acceptancesOf(ctx.organization.id, items.map((q) => q.id));
    return found(items.map((q) => item({ id: `quote_accepted:${q.id}`, action: 'INVOICE', opens: { kind: 'DOCUMENT', id: q.id }, party: typeof q.customer.name === 'string' ? q.customer.name : null, number: documentNumberLabel(q.docType, q.number), amountMinor: q.grossMinor.toString(), currency: q.currency, at: accepted.get(q.id)?.acceptedAt.toISOString() ?? null })));
  },
};

const receiptRow = ({ expense: e }: NeedsReceiptItem) => item({ id: `needs_receipt:${e.id}`, action: 'ATTACH', opens: { kind: 'EXPENSE', id: e.id }, ...expenseFacts(e), at: `${e.occurredOn}T00:00:00.000Z` });
const incomeRow = ({ payment: p }: { payment: PaymentRecord }) => item({ id: `needs_receipt:${p.id}`, action: 'ATTACH', opens: { kind: 'INCOME', id: p.id }, amountMinor: p.amountMinor.toString(), currency: p.currency, at: `${p.receivedOn}T00:00:00.000Z` });
/** Statement income past these isn't matched to To attach. */
const INCOME_READ = 1000;
const statementIncome = (ctx: Ctx, limit: number) => (ctx.on.needsInvoices ? ctx.store.payments.statementIncomeWithoutInvoice(ctx.organization.id, limit) : Promise.resolve([]));

const needsReceipt: WaitingSource<Ctx> = {
  id: 'needs_receipt',
  filter: 'DOCUMENTS',
  open: works,
  async find(ctx) {
    const { store, organization } = ctx;
    const [ids, pending, invoices, page, income] = await Promise.all([
      ctx.reads.needsReceiptIds(),
      mayApprove(ctx.role) ? ctx.reads.pendingExpenses() : [],
      ctx.on.needsInvoices ? store.payments.statementIncomeWithoutInvoiceCounts(organization.id) : [],
      store.expenses.needsReceipt(organization.id, { limit: WAITING_ITEMS, cursor: null }),
      statementIncome(ctx, openDue(ctx, 'to_attach') ? INCOME_READ : WAITING_ITEMS),
    ]);
    // MUT-2767: an expense also in Expenses to approve, and an income also in To attach, are counted there.
    const toApprove = new Set(pending.map((e) => e.id));
    const toAttach = openDue(ctx, 'to_attach') && income.length > 0 ? new Set((await ctx.shared.toIssue()).items.map((i) => i.entry.id)) : new Set<string>();
    const elsewhere = ids.filter((id) => toApprove.has(id)).length + income.filter(({ payment }) => toAttach.has(payment.id)).length;
    const rows = [...page.items.map(receiptRow), ...income.slice(0, WAITING_ITEMS).map(incomeRow)];
    return { count: ids.length + invoices.reduce((sum, c) => sum + c.count, 0), elsewhere, items: rows.slice(0, WAITING_ITEMS) };
  },
};

/** MUT-2767: the sections whose rows are ticked and marked together: read whole, with the ones older than a year apart. */
export const WAITING_SECTIONS = ['to_issue', 'to_attach', 'needs_receipt'] as const;
export type WaitingSectionId = (typeof WAITING_SECTIONS)[number];

export interface WaitingSection {
  /** Every row of the section, as its group in the whole list counts it. */
  count: number;
  /** Dated within the last year, at most SECTION_ITEMS. */
  items: WaitingItem[];
  /** Dated before `before`: their own closed group. */
  older: { before: string; count: number; items: WaitingItem[] };
  /** The country's rules let income be marked Not for invoice; null where the section has no such mark. */
  notForInvoiceAllowed: boolean | null;
}

const split = <T>(rows: readonly T[], day: (row: T) => string, before: string): [recent: T[], older: T[]] => [rows.filter((r) => day(r) >= before), rows.filter((r) => day(r) < before)];

async function dueSection(ctx: Ctx, id: DueSource, before: string): Promise<WaitingSection> {
  const [[{ items }, repeats], pack] = await Promise.all([readDue(ctx, id), rulesOf(ctx.store, ctx.organization.id)]);
  const [recent, older] = split([...items].sort(oldestFirst), (i) => i.date, before);
  const [recentRepeats, olderRepeats] = split(repeats, (r) => r.date, before);
  const [rows, olderRows] = await Promise.all([dueRows(ctx, id, recent.slice(0, SECTION_ITEMS), recentRepeats), dueRows(ctx, id, older.slice(0, SECTION_ITEMS), olderRepeats)]);
  return {
    count: items.length + repeats.length,
    items: rows.slice(0, SECTION_ITEMS),
    older: { before, count: older.length + olderRepeats.length, items: olderRows.slice(0, SECTION_ITEMS) },
    notForInvoiceAllowed: pack.issuing.notForInvoiceAllowed,
  };
}

async function receiptSection(ctx: Ctx, before: string): Promise<WaitingSection> {
  const { expenses, payments } = ctx.store;
  const org = ctx.organization.id;
  const recentDays = { from: before };
  const olderDays = { to: addDays(before, -1) };
  const [ids, olderIds, recent, older, income, invoices] = await Promise.all([
    ctx.reads.needsReceiptIds(),
    expenses.needsReceiptIds(org, olderDays),
    expenses.needsReceipt(org, { limit: SECTION_ITEMS, cursor: null }, recentDays),
    expenses.needsReceipt(org, { limit: SECTION_ITEMS, cursor: null }, olderDays),
    statementIncome(ctx, INCOME_READ),
    ctx.on.needsInvoices ? payments.statementIncomeWithoutInvoiceCounts(org) : [],
  ]);
  const [recentIncome, olderIncome] = split(income, (i) => i.payment.receivedOn, before);
  return {
    count: ids.length + invoices.reduce((sum, c) => sum + c.count, 0),
    items: [...recent.items.map(receiptRow), ...recentIncome.map(incomeRow)].slice(0, SECTION_ITEMS),
    older: { before, count: olderIds.length + olderIncome.length, items: [...older.items.map(receiptRow), ...olderIncome.map(incomeRow)].slice(0, SECTION_ITEMS) },
    notForInvoiceAllowed: null,
  };
}

/** One section whole, for the people its group is open to; null for anyone else. */
export async function waitingSectionOf(ctx: Ctx, id: WaitingSectionId): Promise<WaitingSection | null> {
  const before = monthsBefore(ctx.today, OLDER_MONTHS);
  if (id === 'needs_receipt') return works(ctx) ? receiptSection(ctx, before) : null;
  return openDue(ctx, id) ? dueSection(ctx, id, before) : null;
}

/** Each read once per request, and only when a source asks. */
export function profileWaitingReads(store: LedgerStore, organizationId: string): Ctx['reads'] {
  let ids: Promise<string[]> | null = null;
  let pending: Promise<ExpenseRecord[]> | null = null;
  return {
    needsReceiptIds: () => (ids ??= store.expenses.needsReceiptIds(organizationId)),
    pendingExpenses: () => (pending ??= store.expenses.list(organizationId, { approval: 'PENDING' }, { limit: APPROVAL_QUEUE_LIMIT, cursor: null }).then((p) => p.items)),
  };
}

const monthOpen: WaitingSource<Ctx> = {
  id: 'month_not_closed',
  filter: 'DOCUMENTS',
  open: (ctx) => ctx.business && mayApprove(ctx.role),
  async find(ctx) {
    const month = monthNotClosed(ctx.organization.closedThroughMonth, ctx.today);
    return month ? found([item({ id: `month_not_closed:${month}`, action: 'OPEN', opens: { kind: 'MONTH', id: month } })]) : EMPTY;
  },
};

const bill: WaitingSource<Ctx> = {
  id: 'bill',
  filter: 'PAY',
  open: works,
  async find(ctx) {
    const { items } = await ctx.store.bills.list(ctx.organization.id, { status: 'OPEN', dueOnOrBefore: addDays(ctx.today, DUE_SOON_DAYS) }, all);
    return found(items.filter((b) => b.status === 'OPEN').map((b) => item({ id: `bill:${b.id}`, action: 'PAY', opens: { kind: 'BILL', id: b.id }, party: b.vendor, number: b.reference, amountMinor: billOutstanding(b).toString(), currency: b.currency, dueOn: b.dueDate })));
  },
};

const cheques = (id: 'cheque_out' | 'cheque_in', direction: 'ISSUED' | 'RECEIVED'): WaitingSource<Ctx> => ({
  id,
  filter: 'PAY',
  open: (ctx) => works(ctx) && ctx.flags.cheques,
  async find(ctx) {
    const { items } = await ctx.store.cheques.list(ctx.organization.id, { direction, toClear: true, maturityBefore: addDays(ctx.today, DUE_SOON_DAYS) }, all);
    // One still in hand is taken to the bank; one already there, or given to a supplier, is only watched until it clears.
    return found(items.map((c) => item({ id: `${id}:${c.id}`, action: c.state === 'IN_HAND' ? 'DEPOSIT' : 'OPEN', opens: { kind: 'CHEQUE', id: c.id }, party: c.counterparty?.name ?? null, number: c.number, amountMinor: c.amountMinor.toString(), currency: c.currency, dueOn: c.maturityOn })));
  },
});

/** The owner's unread conversations with accountants, or their questions about a document (Home's Accountant section). */
const threads = (id: 'conversation' | 'inquiry', kind: 'accountant' | 'document_inquiry'): WaitingSource<Ctx> => ({
  id,
  filter: 'MESSAGES',
  open: (ctx) => ctx.owner && ctx.on.conversations,
  async find(ctx) {
    const rows = await ctx.store.support.unreadThreadsOf({ userId: ctx.userId, organizationId: ctx.organization.id, kinds: [kind], authorKinds: ['accountant'] });
    return found(rows.map((t) => item({ id: `${id}:${t.threadId}`, action: 'ANSWER', opens: { kind: 'THREAD', id: t.threadId }, party: t.latestAuthorName, at: t.latestAt.toISOString(), count: t.unread })));
  },
});

export const PROFILE_WAITING_SOURCES: readonly WaitingSource<Ctx>[] = [
  review, statements, invoiceCopies, sentBack, chequeIntake, form101, booksCheck,
  expenseApproval, handover, accountantRequest, budget,
  documentRequest, vatPeriod, periodRequest, dueEntries('to_issue'), dueEntries('to_attach'), quoteChangesAsked, quoteAccepted, needsReceipt, monthOpen,
  bill, cheques('cheque_out', 'ISSUED'), cheques('cheque_in', 'RECEIVED'),
  threads('conversation', 'accountant'), threads('inquiry', 'document_inquiry'),
];
