import { isIsoDate, type IsoDate } from '../dates.js';
import { formatMoney, type Currency } from '../money.js';
import type { PaymentAccountKind, StatementChoiceRecord, StatementConfirmCounts, StatementConfirmEntry, StatementProfileCounts } from '../repositories/ports.js';
import { paidWithForAccount } from '../payment-accounts/rules.js';
import { rowKeyHash, type RowResult } from './suggest.js';
import type { StatementReading } from './types.js';

/**
 * MUT-1135 (epic MUT-790): what Confirm writes for each row of a reviewed statement, worked out from the reading, the
 * suggestions and the person's stored choices (the choice wins). Pure: the route hands everything in, the store writes
 * the result in one transaction (`bankStatementReads.confirm`).
 *
 * Money keeps the bank's amount and currency (ADR-004), never converted. A row is signed from the account holder's
 * side, so money out becomes a positive expense, money in an income, and money in taken as an expense a negative
 * (refund) expense. A purchase in another currency records the charged amount and notes what was spent; an instalment
 * notes which payment it is. Nothing here is logged.
 */

/** MUT-2089: AMOUNT_INVALID, a row of zero written as an expense (never an empty expense). */
export type ConfirmRefusalReason = 'SIGN_REQUIRED' | 'CHOICE_NOT_ALLOWED' | 'INCOME_NOT_ALLOWED' | 'LINK_REQUIRED' | 'AMOUNT_INVALID' | 'TARGET_REQUIRED';

export interface ConfirmRefusal {
  rowKey: string;
  reason: ConfirmRefusalReason;
}

export interface ConfirmPlan {
  entries: StatementConfirmEntry[];
  counts: StatementConfirmCounts;
  /** Every category and client the entries name, for the route to check they are still the profile's. */
  categoryIds: string[];
  customerIds: string[];
  /** MUT-1358: the same, per profile a row goes to (`profileId` null: the upload's), so the route checks each against its own profile. */
  refs: Array<{ profileId: string | null; categoryIds: string[]; customerIds: string[] }>;
}

export interface ConfirmPlanOptions {
  /** Malafat feeds this profile's income: a statement row can't become one. */
  malafat: boolean;
  requestId: string | null;
  /**
   * MUT-1472 (ADR-482): the account the statement is from. Its expense rows are paid with the statement's kind (a card
   * statement's by CARD, a bank statement's by BANK) and name the account; income rows name it when it is a bank
   * account (money in lands in one). Absent: an older caller, nothing changes.
   */
  account?: { kind: PaymentAccountKind | null; id: string | null };
  /**
   * MUT-1358 (ADR-504): the upload's profile, so `counts.profiles` can name it beside the others.
   * Rows a person sent to another profile carry `targetProfileId` on their choice; that profile's own account of the
   * statement's kind (`accounts`) and whether Malafat feeds its income (`malafatProfiles`) are handed in by the route.
   */
  profileId?: string;
  accounts?: ReadonlyMap<string, { kind: PaymentAccountKind | null; id: string | null }>;
  malafatProfiles?: ReadonlySet<string>;
  /**
   * MUT-1831: the To-review receipts rows link to, by id, as read (the route loads them from each row's profile; a
   * category is passed only while it is live there). Absent from the map: the row's own date and text stand in.
   */
  receipts?: ReadonlyMap<string, LinkedReceipt>;
  /**
   * MUT-1391: an agent's review has no upload profile: every written row names its own here, and one with none refuses
   * the Confirm (TARGET_REQUIRED). Absent: an uploaded statement, whose rows go to its profile unless sent elsewhere.
   */
  profileOf?: ReadonlyMap<string, string | null>;
  /** MUT-1391: the receipt that came with a line, by row key, while it still waits To review. */
  ownReceipts?: ReadonlyMap<string, string>;
  /** MUT-2768: rows with no choice of their own that were found already in another profile, and go there. */
  foundIn?: ReadonlyMap<string, string>;
}

/** MUT-1831: what was read off a To-review receipt a row links to. */
export interface LinkedReceipt {
  occurredOn: string | null;
  vendor: string | null;
  categoryId: string | null;
}

/** One row of the reading, signed or not. */
interface PlanRow {
  rowKey: string;
  date: string;
  description: string;
  /** Unsigned, in minor units of `currency`. */
  amountMinor: bigint;
  currency: Currency;
  /** 1 money in, -1 money out, null when the reader could not tell. */
  direction: 1 | -1 | null;
  original: { amountMinor: string; currency: Currency } | null;
  installment: { number: number; of: number } | null;
  note?: string | null;
}

function rowsOf(reading: StatementReading): PlanRow[] {
  return [
    ...reading.transactions.map((t): PlanRow => {
      const signed = BigInt(t.amountMinor);
      return { rowKey: t.rowKey, date: t.date, description: t.description, amountMinor: signed < 0n ? -signed : signed, currency: t.currency, direction: signed < 0n ? -1 : 1, original: t.original, installment: t.installment, note: t.note ?? null };
    }),
    ...(reading.undecided ?? []).map((u): PlanRow => ({ rowKey: u.rowKey, date: u.date, description: u.description, amountMinor: BigInt(u.amountMinor), currency: u.currency, direction: null, original: null, installment: null })),
  ];
}

/** What the person keeps of the statement on an expense: the original price and the instalment, figures only. */
export function statementNote(row: Pick<PlanRow, 'original' | 'installment' | 'note'>): string | null {
  const parts: string[] = [];
  if (row.original) parts.push(`${formatMoney({ minor: BigInt(row.original.amountMinor), currency: row.original.currency })} ${row.original.currency}`);
  if (row.installment) parts.push(`${row.installment.number}/${row.installment.of}`);
  if (row.note) parts.push(row.note);
  return parts.length > 0 ? parts.join(' · ') : null;
}

/** YYYY-MM of the statement: its own date, else its latest row, else null (the caller uses the month it was confirmed in). */
export function statementMonthOf(reading: StatementReading): string | null {
  if (reading.statementDate && isIsoDate(reading.statementDate)) return reading.statementDate.slice(0, 7);
  const dates = rowsOf(reading).map((r) => r.date).filter((d) => isIsoDate(d)).sort();
  return dates.at(-1)?.slice(0, 7) ?? null;
}

/** An expense or income's text: the bank's description, as the person may have rewritten it (at most 200 characters). */
const textOf = (row: PlanRow, choice: StatementChoiceRecord | undefined) => (choice?.description ?? row.description).trim().slice(0, 200) || null;

type ExpenseFields = Extract<StatementConfirmEntry, { kind: 'expense' }>['expense'];

/** The parts every expense Confirm writes share: no VAT, no client or project, the statement's account. */
function expenseOf(fields: Pick<ExpenseFields, 'occurredOn' | 'amountMinor' | 'currency' | 'vendor' | 'categoryId' | 'notes'>, account: ConfirmPlanOptions['account']): ExpenseFields {
  return {
    ...fields,
    title: null,
    customerId: null,
    projectId: null,
    vatTreatment: null,
    vatRateBasisPoints: null,
    netMinor: null,
    vatMinor: null,
    allocationNumber: null,
    ...(account?.kind ? { paidWith: paidWithForAccount(account.kind) } : {}),
    ...(account?.id ? { paymentAccountId: account.id } : {}),
  };
}

/** What an approved receipt remembers of the expense it became. */
const approvedFields = (e: ExpenseFields) => ({ occurredOn: e.occurredOn, amountMinor: e.amountMinor.toString(), currency: e.currency, vendor: e.vendor, categoryId: e.categoryId });

export function planConfirm(
  reading: StatementReading,
  results: ReadonlyMap<string, RowResult>,
  choices: ReadonlyMap<string, StatementChoiceRecord>,
  options: ConfirmPlanOptions,
): { kind: 'plan'; plan: ConfirmPlan } | { kind: 'refused'; refusal: ConfirmRefusal } {
  const entries: StatementConfirmEntry[] = [];
  const counts: StatementConfirmCounts = { addedExpense: 0, addedIncome: 0, linked: 0, skipped: 0, duplicates: 0 };
  const categoryIds = new Set<string>();
  const customerIds = new Set<string>();
  const refs = new Map<string | null, { categoryIds: Set<string>; customerIds: Set<string> }>();
  const refsOf = (profileId: string | null) => refs.get(profileId) ?? refs.set(profileId, { categoryIds: new Set(), customerIds: new Set() }).get(profileId)!;
  const perProfile = new Map<string, StatementProfileCounts>();
  const profileCounts = (profileId: string) => perProfile.get(profileId) ?? perProfile.set(profileId, { profileId, addedExpense: 0, addedIncome: 0, linked: 0, skipped: 0 }).get(profileId)!;
  for (const row of rowsOf(reading)) {
    const suggestion: RowResult['suggestion'] = results.get(row.rowKey)?.suggestion ?? { choice: 'SKIP' as const, reason: null };
    const choice = choices.get(row.rowKey);
    // MUT-1358: a row may have only its profile chosen; what to do with it is then the suggestion (for that profile).
    const explicit = choice?.choice ? choice : undefined;
    const target = (options.profileOf ? options.profileOf.get(row.rowKey) : (choice ? choice.targetProfileId : options.foundIn?.get(row.rowKey))) ?? undefined;
    const here = { ...(target ? { targetProfileId: target } : {}) };
    const where = target ?? options.profileId ?? '';
    const account = (target ? options.accounts?.get(target) : options.account) ?? undefined;
    const malafat = target ? (options.malafatProfiles?.has(target) ?? false) : options.malafat;
    const decided = choice?.choice ?? suggestion.choice;
    const rowKeySha256 = rowKeyHash(row.rowKey);
    const direction = row.direction ?? (choice?.sign === 'IN' ? 1 : choice?.sign === 'OUT' ? -1 : null);
    const refuse = (reason: ConfirmRefusalReason) => ({ kind: 'refused' as const, refusal: { rowKey: row.rowKey, reason } });
    if (decided === 'SKIP') {
      entries.push({ kind: 'skip', rowKeySha256, ...here });
      counts.skipped += 1;
      profileCounts(where).skipped += 1;
      if (suggestion.reason === 'dup') counts.duplicates += 1;
      continue;
    }
    if (options.profileOf && !target) return refuse('TARGET_REQUIRED');
    if (direction === null) return refuse('SIGN_REQUIRED');
    // MUT-2089: a row of zero is never written as an expense or income; skip it instead.
    if (row.amountMinor === 0n) return refuse('AMOUNT_INVALID');
    const occurredOn = (choice?.occurredOn ?? row.date) as IsoDate;
    if (decided === 'LINK') {
      const link = explicit ? explicit.link : suggestion.link;
      if (!link) return refuse('LINK_REQUIRED');
      // MUT-2558: money in is a recorded payment, money out an expense or a receipt; never the other way.
      if ((direction === 1) !== (link.kind === 'payment')) return refuse('CHOICE_NOT_ALLOWED');
      if (link.kind === 'payment') {
        if (malafat) return refuse('INCOME_NOT_ALLOWED');
        entries.push({ kind: 'linkPayment', rowKeySha256, paymentId: link.id, receivedMinor: row.amountMinor, currency: row.currency, ...here });
        counts.linked += 1;
        profileCounts(where).linked += 1;
        continue;
      }
      if (link.kind === 'receipt') {
        // MUT-1831: the receipt approved as the row's expense: what was read off it, the bank's amount and the statement's account.
        const read = options.receipts?.get(link.id);
        const expense = expenseOf(
          {
            occurredOn: (read?.occurredOn ?? row.date) as IsoDate, amountMinor: row.amountMinor, currency: row.currency,
            vendor: read?.vendor?.trim().slice(0, 200) || suggestion.vendor?.trim().slice(0, 200) || textOf(row, undefined),
            categoryId: read?.categoryId ?? null, notes: statementNote(row),
          },
          account,
        );
        entries.push({ kind: 'expense', rowKeySha256, expense, receipt: { id: link.id, approved: approvedFields(expense) }, ...here });
        counts.linkedReceipts = (counts.linkedReceipts ?? 0) + 1;
      } else {
        entries.push({ kind: 'link', rowKeySha256, expenseId: link.id, ...here });
      }
      counts.linked += 1;
      profileCounts(where).linked += 1;
      continue;
    }
    if (decided === 'INCOME') {
      if (direction !== 1) return refuse('CHOICE_NOT_ALLOWED');
      if (malafat) return refuse('INCOME_NOT_ALLOWED');
      const customerId = choice?.customerId ?? (suggestion.choice === 'INCOME' ? (suggestion.customerId ?? null) : null);
      if (customerId) {
        customerIds.add(customerId);
        refsOf(target ?? null).customerIds.add(customerId);
      }
      entries.push({
        kind: 'income',
        rowKeySha256,
        ...here,
        income: {
          customerId, projectId: null, currency: row.currency, amountMinor: row.amountMinor, receivedOn: occurredOn, method: 'BANK', notes: textOf(row, choice), requestId: options.requestId,
          ...(account?.id && account.kind === 'BANK' ? { paymentAccountId: account.id } : {}),
        },
      });
      counts.addedIncome += 1;
      profileCounts(where).addedIncome += 1;
      continue;
    }
    // EXPENSE: money out is spent; money in taken as an expense is money back (a negative expense).
    const categoryId = choice?.categoryId ?? (suggestion.choice === 'EXPENSE' ? (suggestion.categoryId ?? null) : null);
    if (categoryId) {
      categoryIds.add(categoryId);
      refsOf(target ?? null).categoryIds.add(categoryId);
    }
    const expense = expenseOf(
      {
        occurredOn,
        amountMinor: direction === -1 ? row.amountMinor : -row.amountMinor,
        currency: row.currency,
        // The vendor as the person wrote it, else the AI's clean name (MUT-1361), else as the bank printed it;
        // MUT-254's linking resolves it to a vendor later (vendorId stays null here).
        vendor: choice?.description?.trim() ? textOf(row, choice) : (suggestion.vendor?.trim().slice(0, 200) || textOf(row, choice)),
        categoryId,
        notes: statementNote(row),
      },
      account,
    );
    const ownReceipt = direction === -1 ? options.ownReceipts?.get(row.rowKey) : undefined;
    entries.push({
      kind: 'expense',
      rowKeySha256,
      ...here,
      expense,
      ...(ownReceipt ? { receipt: { id: ownReceipt, approved: approvedFields(expense) } } : {}),
    });
    counts.addedExpense += 1;
    profileCounts(where).addedExpense += 1;
  }
  // Per profile only when a row went elsewhere: a statement kept whole in its profile counts exactly as before.
  if (entries.some((e) => e.targetProfileId)) counts.profiles = [...perProfile.values()];
  return {
    kind: 'plan',
    plan: {
      entries, counts, categoryIds: [...categoryIds], customerIds: [...customerIds],
      refs: [...refs].map(([profileId, r]) => ({ profileId, categoryIds: [...r.categoryIds], customerIds: [...r.customerIds] })),
    },
  };
}
