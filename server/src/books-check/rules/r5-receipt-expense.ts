import { EXACT_AMOUNT_MATCHES, VENDOR_EQUAL_SCORE, type ExpenseIndex, type Probe, type ScoredCandidate } from '../match.js';
import type { SnapReceipt } from '../types.js';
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
  /** Plan D3: one candidate, amount equal (or a recorded conversion leg), the same vendor, a printed date, and no other receipt wants that expense. */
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

export function matchProbes(inputs: readonly ProbeInput[], index: ExpenseIndex): ProbeResult[] {
  const all = inputs.map((input) => ({ input, candidates: index.candidates(input.probe) }));
  // Two receipts wanting one expense (two same-vendor same-day receipts): neither is sure.
  const wanted = new Map<string, number>();
  for (const { candidates } of all) for (const c of candidates) wanted.set(c.expenseId, (wanted.get(c.expenseId) ?? 0) + 1);
  return all.map(({ input, candidates }) => {
    const only = candidates.length === 1 ? candidates[0]! : null;
    const exact =
      only !== null &&
      EXACT_AMOUNT_MATCHES.has(only.amountMatch) &&
      only.vendorScore !== null &&
      only.vendorScore >= VENDOR_EQUAL_SCORE &&
      input.probe.date !== null &&
      wanted.get(only.expenseId) === 1;
    return { input, candidates, exact };
  });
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
