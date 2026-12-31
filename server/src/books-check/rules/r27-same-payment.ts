import type { SnapPaymentPair, SnapPairSide } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R27 (MUT-2560, ADR-815 d6 and d8): two entries that may be one payment. Always SUGGESTED, so Fix all never takes it. The
 * fingerprint is both entries at their versions: Ignore holds until either changes.
 */
export function r27Findings(pairs: readonly SnapPaymentPair[]): DraftFinding[] {
  return pairs.map(({ keep, drop, currency, blocked }) => ({
    rule: 'R27',
    confidence: 'SUGGESTED',
    subjectKey: pairKey(keep.id, drop.id),
    subjectOn: keep.receivedOn > drop.receivedOn ? keep.receivedOn : drop.receivedOn,
    refs: { receiptIds: [], expenseIds: [], candidates: [] },
    action: 'JOIN_PAYMENTS',
    actionArgs: { ...sideArgs('keep', keep), ...sideArgs('drop', drop), currency, blocked },
    fingerprintParts: paymentParts([keep, drop]),
  }));
}

export const pairKey = (a: string, b: string): string => `R27:p:${[a, b].sort().join(':')}`;

export const paymentParts = (sides: ReadonlyArray<{ id: string; version: number }>): string[] => sides.map((s) => `${s.id}:${s.version}`);

function sideArgs(name: 'keep' | 'drop', side: SnapPairSide): Record<string, string | null> {
  return {
    [`${name}PaymentId`]: side.id,
    [`${name}Number`]: side.number,
    [`${name}On`]: side.receivedOn,
    [`${name}AmountMinor`]: side.amountMinor.toString(),
    [`${name}Customer`]: side.customerName,
    [`${name}Project`]: side.projectName,
    [`${name}From`]: side.recordedIn,
  };
}
