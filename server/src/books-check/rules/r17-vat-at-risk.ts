import type { Snapshot } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R17 (MUT-1795, epic MUT-1402, ADR-635): VAT at risk. One SUGGESTED finding per profile and VAT period while expenses
 * on Needs receipt in the period whose return is next due carry VAT that might be lost (`expenses/vat-at-risk.ts`).
 * None at count 0, nor when the profile is not VAT-registered or files no VAT. Its fix opens Needs receipt narrowed to
 * the period; nothing to apply here. The fingerprint is the period and the counted ids, so "Later" (a dismissal) holds
 * until an expense joins. Home never reads it (no totals on Home).
 */
export function r17Findings(snapshot: Pick<Snapshot, 'vatAtRisk'>): DraftFinding[] {
  const risk = snapshot.vatAtRisk;
  if (!risk || !risk.period || risk.count === 0 || (risk.state !== 'OK' && risk.state !== 'RATE_MISSING')) return [];
  const { key, start, end } = risk.period;
  return [
    {
      rule: 'R17',
      confidence: 'SUGGESTED',
      subjectKey: `R17:p:${key}`,
      subjectOn: end,
      refs: { receiptIds: [], expenseIds: [...risk.expenseIds], candidates: [] },
      action: 'OPEN_NEEDS_RECEIPT',
      actionArgs: { periodKey: key, from: start, to: end },
      fingerprintParts: [`period:${key}`, ...risk.expenseIds],
    },
  ];
}
