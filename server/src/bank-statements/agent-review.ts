import { numbersOf, type DocumentNumber } from '../expenses/identifiers.js';
import { createHash } from 'node:crypto';
import type { SuggestedProfile } from '../expenses/profile-suggestion.js';
import { firstElsewhere, inBooks } from './other-profiles.js';
import { loadPersonHistory, type PersonHistory } from './person-history.js';
import { profilePicks } from './profile-picks.js';
import type { Currency } from '../money.js';
import type { IsoDate } from '../dates.js';
import type { BankStatementReadRecord, LedgerStore, Organization, StatementChoiceRecord } from '../repositories/ports.js';
import { loadProfileContext } from './context.js';
import { rowKeyOf } from './read.js';
import { suggest, type RowResult, type SuggestContext } from './suggest.js';
import type { SectionCheck, StatementReading, StatementTransaction } from './types.js';

/**
 * MUT-1391 (epic MUT-432, ADR-746): lines an agent sent through MCP, held as a statement read with no file (`source`
 * 'agent') until the person who connected it confirms them, a profile per row. The reading has the statements' own shape,
 * so suggestions, choices, Confirm and Undo are the statements'. What differs is here: a row's profile is part of the
 * reading (there is no upload profile to fall back on, so a row may have none and waits for the person), money back is
 * skipped, and a purchase already in any of their profiles is matched there. Nothing here is logged.
 */
export const AGENT_REVIEW_MAX_LINES = 500;
/** A person's reviews listed at once: a review lives 7 days. */
export const AGENT_REVIEWS_LISTED_MAX = 50;

export interface AgentLine {
  vendor: string | null;
  description: string | null;
  /** Positive for a purchase, negative for a credit or a refund. */
  amountMinor: bigint;
  currency: Currency;
  occurredOn: IsoDate;
  receiptId: string | null;
}

/** The set as one text, whatever order the lines came in: the same set sent again is the same review. */
export function linesSha256(lines: readonly AgentLine[]): string {
  const canonical = lines
    .map((l) => JSON.stringify([l.occurredOn, l.amountMinor.toString(), l.currency, l.vendor ?? '', l.description ?? '', l.receiptId ?? '']))
    .sort();
  return createHash('sha256').update(canonical.join('\n')).digest('hex');
}

function checksOf(lines: readonly AgentLine[], printed: ReadonlyArray<{ currency: Currency; amountMinor: bigint }>): SectionCheck[] {
  return printed.map((p) => {
    const read = lines.filter((l) => l.currency === p.currency).reduce((sum, l) => sum + l.amountMinor, 0n);
    return { page: 1, currency: p.currency, printedMinor: p.amountMinor.toString(), readMinor: read.toString(), matches: read === p.amountMinor };
  });
}

/** The lines in the statements' shape: signed from the person's side (a purchase is negative), the vendor kept as typed. */
export function buildAgentReading(lines: readonly AgentLine[], printed: ReadonlyArray<{ currency: Currency; amountMinor: bigint }> = []): StatementReading {
  const seen = new Map<string, number>();
  const transactions = lines.map((l): StatementTransaction => {
    const amountMinor = (-l.amountMinor).toString();
    const description = l.vendor ?? l.description ?? '';
    const identity = JSON.stringify([l.occurredOn, amountMinor, l.currency, description]);
    const occurrence = seen.get(identity) ?? 0;
    seen.set(identity, occurrence + 1);
    return {
      page: 1, date: l.occurredOn, description, category: null, amountMinor, currency: l.currency, original: null, installment: null, balanceMinor: null,
      rowKey: rowKeyOf({ accountTail: null, date: l.occurredOn, amountMinor, currency: l.currency, description, occurrence }),
      suggestedProfileId: null,
      receiptId: l.receiptId,
      note: l.vendor ? l.description : null,
    };
  });
  const currencies = new Set(lines.map((l) => l.currency));
  // `unknown`: the lines may be a card's, a bank's or a pile of receipts; Confirm then says nothing about how they were paid.
  return { kind: 'unknown', accountTail: null, statementDate: null, currency: currencies.size === 1 ? [...currencies][0]! : null, transactions, unreadable: [], undecided: [], checks: checksOf(lines, printed) };
}

/** Money in on an agent's line: a credit or a refund, skipped unless the person says otherwise. */
export const isCredit = (row: Pick<StatementTransaction, 'amountMinor'>): boolean => !row.amountMinor.startsWith('-');

/** The profile a row goes to by what is stored: the person's, else the suggested one, else none (it waits for them). */
export function storedTargetOf(row: Pick<StatementTransaction, 'suggestedProfileId'>, choice: Pick<StatementChoiceRecord, 'targetProfileId'> | undefined): string | null {
  return choice?.targetProfileId ?? row.suggestedProfileId ?? null;
}

/** Every profile a review touches: where it lives and each row's profile. It is named on Home in all of them. */
export function touchedProfiles(read: BankStatementReadRecord, choices: readonly StatementChoiceRecord[]): Set<string> {
  const byKey = new Map(choices.map((c) => [c.rowKey, c] as const));
  const touched = new Set([read.organizationId]);
  for (const row of read.result?.transactions ?? []) {
    const target = storedTargetOf(row, byKey.get(row.rowKey));
    if (target) touched.add(target);
  }
  return touched;
}

/** Whether some row still waits for its profile (credits and rows the person skipped need none). */
export function lacksProfile(read: BankStatementReadRecord, choices: readonly StatementChoiceRecord[]): boolean {
  const byKey = new Map(choices.map((c) => [c.rowKey, c] as const));
  return (read.result?.transactions ?? []).some((row) => {
    const choice = byKey.get(row.rowKey);
    if (choice?.choice === 'SKIP' || (isCredit(row) && !choice?.choice)) return false;
    return storedTargetOf(row, choice) === null;
  });
}

/**
 * MUT-2764: a line that came with its receipt has that receipt's numbers; give them and the expenses' own to the
 * matcher. A line without one has no number: a bank's reference is not a document's.
 */
async function numbered(store: LedgerStore, targets: readonly Organization[], rows: readonly StatementTransaction[], context: SuggestContext): Promise<SuggestContext> {
  const rowNumbers = new Map<string, DocumentNumber[]>();
  for (const row of rows) {
    for (const o of targets) {
      const receipt = await store.expenseReceipts.getById(o.id, row.receiptId!);
      if (!receipt) continue;
      const numbers = numbersOf(receipt.suggested, receipt.documentKind);
      if (numbers.length) rowNumbers.set(row.rowKey, numbers);
      break;
    }
  }
  if (rowNumbers.size === 0) return context;
  const theirs = new Map<string, DocumentNumber[]>();
  for (const p of await store.expenseReceipts.papersOnExpenses(targets.map((o) => o.id), context.candidates.map((c) => c.id))) {
    theirs.set(p.expenseId, [...(theirs.get(p.expenseId) ?? []), ...numbersOf(p.suggested, p.documentKind)]);
  }
  return { ...context, rowNumbers, candidates: context.candidates.map((c) => (theirs.has(c.id) ? { ...c, numbers: theirs.get(c.id)! } : c)) };
}

export interface AgentRowDecisions {
  results: Map<string, RowResult>;
  /** The profile each row goes to now; null: the person chooses. */
  profileOf: Map<string, string | null>;
}

/**
 * Each row's suggestion and profile. A row is worked out against the profile it goes to, with the statements' own rules;
 * one the person has not touched that is already in another of their profiles goes there, linked to what is there.
 */
export async function decideAgentRows(
  store: LedgerStore,
  input: { userId: string; readId: string; reading: StatementReading; choices: ReadonlyMap<string, StatementChoiceRecord>; targets: readonly Organization[]; history?: PersonHistory | null },
): Promise<AgentRowDecisions> {
  const { reading, choices, targets, history } = input;
  const results = new Map<string, RowResult>();
  const profileOf = new Map<string, string | null>();
  const debits = reading.transactions.filter((t) => !isCredit(t));
  const reachable = new Set(targets.map((o) => o.id));
  const only = (rows: StatementTransaction[]): StatementReading => ({ ...reading, transactions: rows, undecided: [] });
  const contexts = new Map<string, SuggestContext>(
    debits.length === 0 ? [] : await Promise.all(targets.map(async (o) => [o.id, (await loadProfileContext(store, o, input.readId, only(debits), { agentSenderId: input.userId, history: history ?? null })).suggest] as const)),
  );
  const expensesOnly = (c: SuggestContext): SuggestContext => ({ ...c, candidates: c.candidates.filter((x) => x.kind !== 'receipt') });

  const groups = new Map<string, StatementTransaction[]>();
  for (const row of reading.transactions) {
    const stored = storedTargetOf(row, choices.get(row.rowKey));
    const target = stored && reachable.has(stored) ? stored : null;
    profileOf.set(row.rowKey, target);
    if (isCredit(row)) results.set(row.rowKey, { rowKey: row.rowKey, suggestion: { choice: 'SKIP', reason: 'refund' }, matches: [] });
    else if (target) groups.set(target, [...(groups.get(target) ?? []), row]);
    else results.set(row.rowKey, { rowKey: row.rowKey, suggestion: { choice: 'EXPENSE', reason: null }, matches: [] });
  }
  for (const [profileId, rows] of groups) {
    const context = contexts.get(profileId)!;
    // A line that came with its own receipt is never offered another, and its receipt is never offered to another line.
    const own = new Set(reading.transactions.flatMap((t) => (t.receiptId ? [t.receiptId] : [])));
    const free = { ...context, candidates: context.candidates.filter((c) => c.kind !== 'receipt' || !own.has(c.id)) };
    for (const r of suggest(only(rows.filter((t) => !t.receiptId)), free).transactions) results.set(r.rowKey, r);
    const withReceipt = rows.filter((t) => t.receiptId);
    for (const r of suggest(only(withReceipt), await numbered(store, targets, withReceipt, expensesOnly(context))).transactions) results.set(r.rowKey, r);
  }
  const open = debits.filter((t) => !choices.has(t.rowKey) && results.get(t.rowKey)!.suggestion.choice === 'EXPENSE');
  for (const [rowKey, found] of firstElsewhere(reading, open, targets.map((o) => ({ id: o.id, context: contexts.get(o.id)! })), profileOf)) {
    results.set(rowKey, found.result);
    profileOf.set(rowKey, found.profileId);
  }
  return { results, profileOf };
}

export interface AgentReviewCounts {
  suggested: number;
  toDecide: number;
  alreadyInBooks: number;
  skipped: number;
}

export function agentReviewCounts(reading: StatementReading, decided: AgentRowDecisions, choices: ReadonlyMap<string, StatementChoiceRecord> = new Map()): AgentReviewCounts {
  const counts: AgentReviewCounts = { suggested: 0, toDecide: 0, alreadyInBooks: 0, skipped: 0 };
  for (const row of reading.transactions) {
    const result = decided.results.get(row.rowKey)!;
    if (inBooks(result)) counts.alreadyInBooks += 1;
    else if ((choices.get(row.rowKey)?.choice ?? result.suggestion.choice) === 'SKIP') counts.skipped += 1;
    else if (decided.profileOf.get(row.rowKey)) counts.suggested += 1;
    else counts.toDecide += 1;
  }
  return counts;
}

/**
 * The reading with each row's suggested profile written in: where the purchase already is, else where this vendor was
 * always filed (ADR-503), else where its receipt is waiting, else none.
 */
export async function suggestAgentProfiles(
  store: LedgerStore,
  input: { userId: string; readId: string; reading: StatementReading; targets: readonly Organization[]; receiptProfiles: ReadonlyMap<string, string>; now: Date },
): Promise<StatementReading> {
  const { reading, targets } = input;
  const ids = targets.map((o) => o.id);
  // MUT-2768: a history read that fails still leaves the review, without what history would say.
  const history = await loadPersonHistory(store, input.userId, ids, input.now).catch(() => null);
  const lines = reading.transactions.filter((t) => !isCredit(t)).map((t) => ({ key: t.rowKey, text: t.description, date: t.date, amountMinor: -BigInt(t.amountMinor), currency: t.currency, cardTail: null }));
  const picks = history ? await profilePicks(store, ids, lines, history).catch(() => new Map<string, SuggestedProfile>()) : new Map<string, SuggestedProfile>();
  const transactions = reading.transactions.map((t) => ({
    ...t,
    suggestedProfileId: picks.get(t.rowKey)?.id ?? (t.receiptId ? (input.receiptProfiles.get(t.receiptId) ?? null) : null),
  }));
  const { results, profileOf } = await decideAgentRows(store, { userId: input.userId, readId: input.readId, reading: { ...reading, transactions }, choices: new Map(), targets, history });
  return {
    ...reading,
    transactions: transactions.map((t) => {
      const suggestedProfileId = profileOf.get(t.rowKey) ?? null;
      const pick = picks.get(t.rowKey);
      const found = suggestedProfileId && inBooks(results.get(t.rowKey)!) ? { id: suggestedProfileId, reason: 'alreadyIn' as const, count: null, number: null, sure: true } : null;
      const suggestedProfile = found ?? (pick && pick.id === suggestedProfileId ? pick : null);
      return { ...t, suggestedProfileId, ...(suggestedProfile ? { suggestedProfile } : {}) };
    }),
  };
}

/** Where the record lives: the profile most lines were suggested into; a tie or none, the person's own, else their first. */
export function anchorProfile(reading: StatementReading, targets: readonly Organization[], userId: string): Organization | null {
  const votes = new Map<string, number>();
  for (const t of reading.transactions) if (t.suggestedProfileId) votes.set(t.suggestedProfileId, (votes.get(t.suggestedProfileId) ?? 0) + 1);
  const ranked = [...votes].sort((a, b) => b[1] - a[1]);
  if (ranked[0] && ranked[0][1] !== ranked[1]?.[1]) {
    const winner = targets.find((o) => o.id === ranked[0]![0]);
    if (winner) return winner;
  }
  return targets.find((o) => o.personalOwnerUserId === userId) ?? targets[0] ?? null;
}
