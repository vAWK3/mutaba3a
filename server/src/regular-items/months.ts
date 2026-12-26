import { createHash } from 'node:crypto';
import { addMonths, endOfMonth, monthOf, type IsoDate, type IsoMonth } from '../dates.js';
import { listAll } from '../repositories/list-all.js';
import type { LedgerStore, Organization, PaymentRecord, RegularItemRecord, RegularMonthRecord } from '../repositories/ports.js';
import { isAsked, loggedByHand, MONTHS_ASKED_BACK, monthsDue, onStatementFor, payDateIn, type MoneyRow } from './money-in.js';
import { dueIn } from './rules.js';

/** MUT-2622 (ADR-795): the months the person answered, read against the money that is really there. */
export interface LiveAnswer {
  itemId: string;
  month: IsoMonth;
  state: RegularMonthRecord['state'];
  amountMinor: bigint;
  paymentId: string | null;
  withdrawalId: string | null;
}

/** The key a month's payment is written with, so it is written once only. */
export const monthRequestKey = (answerId: string): string => createHash('sha256').update(`regular_month:${answerId}`).digest('hex');

/** The payment as it stands after corrections; null when it was undone. */
async function standing(store: LedgerStore, organizationId: string, paymentId: string): Promise<PaymentRecord | null> {
  let payment = await store.payments.getById(organizationId, paymentId);
  while (payment?.status === 'REVERSED') payment = await store.payments.findReplacedBy(organizationId, payment.id);
  return payment;
}

/** What an answer row means today: null when its money was never written or was undone, so the month is asked again. */
export async function liveAnswer(store: LedgerStore, you: Organization, userId: string, row: RegularMonthRecord): Promise<LiveAnswer | null> {
  const base = { itemId: row.itemId, month: row.month, state: row.state };
  if (row.state === 'NOT_RECEIVED') return { ...base, amountMinor: 0n, paymentId: null, withdrawalId: null };
  if (row.paymentId) {
    const payment = await standing(store, you.id, row.paymentId);
    return payment && { ...base, amountMinor: payment.amountMinor, paymentId: payment.id, withdrawalId: null };
  }
  if (row.withdrawalId) {
    const withdrawal = await store.ownWithdrawals.getById({ personUserId: userId }, row.withdrawalId);
    return withdrawal && { ...base, amountMinor: withdrawal.amountMinor, paymentId: null, withdrawalId: withdrawal.id };
  }
  return null;
}

export interface Question {
  itemId: string;
  month: IsoMonth;
  dueOn: IsoDate;
  amountMinor: bigint;
  currency: string;
  /** Money a bank statement already has that month: Received links to it. */
  statement: { paymentId: string; amountMinor: bigint } | null;
}

const toRow = (p: PaymentRecord): MoneyRow => ({ id: p.id, currency: p.currency, amountMinor: p.amountMinor, receivedOn: p.receivedOn, moneyKind: p.moneyKind ?? null, payer: p.payer ?? null, onStatement: Boolean(p.statementConfirmId ?? p.statementLinkConfirmId) });

export async function readMonths(store: LedgerStore, you: Organization, userId: string, items: readonly RegularItemRecord[], today: IsoDate) {
  const asked = items.filter(isAsked);
  if (asked.length === 0) return { answers: [] as LiveAnswer[], questions: [] as Question[] };
  const month = monthOf(today);
  const from = `${addMonths(month, -MONTHS_ASKED_BACK)}-01`;
  const [stored, payments] = await Promise.all([
    store.regularItems.months(you.id),
    listAll((cursor) => store.payments.list(you.id, { status: 'POSTED', receivedAfter: from, receivedBefore: endOfMonth(`${month}-01`) }, { limit: 200, cursor })),
  ]);
  const answers = (await Promise.all(stored.map((row) => liveAnswer(store, you, userId, row)))).flatMap((a) => (a ? [a] : []));
  const rows = payments.map(toRow);
  const claimed = new Set(answers.flatMap((a) => (a.paymentId ? [a.paymentId] : [])));
  const answered = new Set(answers.map((a) => `${a.itemId}|${a.month}`));
  const questions: Question[] = [];
  for (const item of asked) {
    for (const m of monthsDue(item, today)) {
      if (answered.has(`${item.id}|${m}`)) continue;
      // Typed by hand with the same kind and payer: that is this month's money, and it is this item's only.
      const own = loggedByHand(item, m, rows, claimed);
      if (own) {
        claimed.add(own.id);
        answers.push({ itemId: item.id, month: m, state: 'RECEIVED', amountMinor: own.amountMinor, paymentId: own.id, withdrawalId: null });
        continue;
      }
      const seen = onStatementFor(item, m, rows, claimed);
      if (seen) claimed.add(seen.id);
      questions.push({ itemId: item.id, month: m, dueOn: payDateIn(item.payDay, m), amountMinor: item.amountMinor, currency: item.currency, statement: seen && { paymentId: seen.id, amountMinor: seen.amountMinor } });
    }
  }
  questions.sort((a, b) => (a.dueOn > b.dueOn ? -1 : a.dueOn < b.dueOn ? 1 : a.itemId < b.itemId ? -1 : 1));
  return { answers, questions };
}

/** Whether `month` is one of the item's turns. */
export const turnsIn = (item: RegularItemRecord, month: IsoMonth): boolean => isAsked(item) && dueIn(item, month);
