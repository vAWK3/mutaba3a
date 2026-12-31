import { addMonths, type IsoMonth } from '../../dates.js';
import { EXACT_AMOUNT_MATCHES, UNKNOWN_VENDOR_MAX_DAYS, VENDOR_EQUAL_SCORE, type ExpenseIndex, type Probe, type ScoredCandidate } from '../match.js';
import type { SnapExpense, SnapReceipt } from '../types.js';
import type { DraftFinding } from './draft.js';

/** Candidates kept on a finding (plan D3: top 3, ranked by amount, then date, then vendor). */
export const TOP_CANDIDATES = 3;

/** One search: a To-review receipt alone, or the receipts of one payment (R2) searched as one. */
export interface ProbeInput {
  receipts: SnapReceipt[];
  probe: Probe;
}

export interface ProbeResult {
  input: ProbeInput;
  candidates: ScoredCandidate[];
  /** Plan D3 as amended (ADR-432 Amendment 2): see `isExact`. */
  exact: boolean;
}

/** The probe for receipts with a total and a currency (a blank total is no search); the first receipt that has each field. */
export function probeOf(receipts: readonly SnapReceipt[]): Probe | null {
  const withTotal = receipts.find((r) => r.totalMinor !== null && r.currency !== null);
  if (!withTotal) return null;
  const first = <T>(pick: (r: SnapReceipt) => T | null): T | null => receipts.map(pick).find((v) => v !== null) ?? null;
  return {
    date: withTotal.date ?? first((r) => r.date),
    receivedOn: withTotal.receivedOn,
    time: withTotal.time ?? first((r) => r.time),
    totalMinor: withTotal.totalMinor!,
    currency: withTotal.currency!,
    vendor: { name: first((r) => r.vendorName), registrationNo: first((r) => r.registrationNo) },
  };
}

/**
 * Plan D3, ADR-432 Amendment 2 (MUT-1306). Always: one candidate in the window, a printed date, and no other receipt
 * wants that expense. Then either the same vendor, with the amount equal (or a recorded conversion leg, or the notes'
 * original amount); or no vendor to compare on one side or both, with the amount equal in the same currency, the same or
 * an adjacent day, and no expense that already has its receipt carrying that amount in the window. A vendor that is
 * read on both sides and differs is never sure; slips and FX matches never are.
 */
function isExact(probe: Probe, candidates: readonly ScoredCandidate[], wantedBy: number, index: ExpenseIndex): boolean {
  if (candidates.length !== 1 || probe.date === null || wantedBy !== 1) return false;
  const only = candidates[0]!;
  if (only.vendorScore !== null) return only.vendorScore >= VENDOR_EQUAL_SCORE && EXACT_AMOUNT_MATCHES.has(only.amountMatch);
  return only.amountMatch === 'exact' && Math.abs(only.daysApart) <= UNKNOWN_VENDOR_MAX_DAYS && !index.hasFiledTwin(probe);
}

export function matchProbes(inputs: readonly ProbeInput[], index: ExpenseIndex): ProbeResult[] {
  const all = inputs.map((input) => ({ input, candidates: index.candidates(input.probe) }));
  // Two receipts wanting one expense (two same-vendor same-day receipts): neither is sure.
  const wanted = new Map<string, number>();
  for (const { candidates } of all) for (const c of candidates) wanted.set(c.expenseId, (wanted.get(c.expenseId) ?? 0) + 1);
  return all.map(({ input, candidates }) => ({
    input,
    candidates,
    exact: isExact(input.probe, candidates, candidates.length === 1 ? wanted.get(candidates[0]!.expenseId)! : 0, index),
  }));
}

/** What a finding stores of its candidates: the top three, without the search's own fields. */
export function storedCandidates(candidates: readonly ScoredCandidate[]) {
  return candidates.slice(0, TOP_CANDIDATES).map(({ expenseId, score, amountMatch }) => ({ expenseId, score, amountMatch }));
}

/** R5 (plan D4): file a lone To-review receipt onto its likely expense. A group's match is carried by its R2 finding. */
export function r5Findings(results: readonly ProbeResult[]): DraftFinding[] {
  const out: DraftFinding[] = [];
  for (const { input, candidates, exact } of results) {
    if (input.receipts.length !== 1 || candidates.length === 0) continue;
    const receipt = input.receipts[0]!;
    const top = candidates[0]!;
    out.push({
      rule: 'R5',
      confidence: exact ? 'EXACT' : 'SUGGESTED',
      subjectKey: `R5:r:${receipt.id}:e:${top.expenseId}`,
      subjectOn: receipt.date ?? receipt.receivedOn,
      refs: { receiptIds: [receipt.id], expenseIds: [top.expenseId], candidates: storedCandidates(candidates) },
      action: 'FILE_ONTO',
      actionArgs: { receiptId: receipt.id, expenseId: top.expenseId },
    });
  }
  return out;
}

/**
 * MUT-1576: a transfer confirmation with no match around its date may be a salary paid in the days after it was
 * entered: the one Salaries expense of that amount in its month or the one before. More than one: nothing is asked.
 */
export function salaryTransferFindings(results: readonly ProbeResult[], open: readonly SnapExpense[], salaryIds: ReadonlySet<string>): DraftFinding[] {
  const unmatched = results.filter(({ input, candidates }) => candidates.length === 0 && input.receipts.length === 1 && input.receipts[0]!.transfer && input.probe.date !== null);
  return r5Findings(
    unmatched.flatMap(({ input }) => {
      const { date, totalMinor, currency } = input.probe;
      const months = [date!.slice(0, 7), addMonths(date!.slice(0, 7) as IsoMonth, -1)];
      const found = open.filter((e) => salaryIds.has(e.id) && e.amountMinor === totalMinor && e.currency === currency && months.includes(e.occurredOn.slice(0, 7)));
      return found.length === 1 ? [{ input, exact: false, candidates: [{ expenseId: found[0]!.id, score: 0, amountMatch: 'exact' as const, daysApart: 0, vendorScore: null }] }] : [];
    }),
  );
}
