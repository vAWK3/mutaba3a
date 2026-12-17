import type { SnapCheque } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R13 (MUT-1422, revised by MUT-1804, ADR-636): a live cheque with no photo. One SUGGESTED finding per cheque, keyed
 * `R13:c:<id>`; its fix adds the photo (ADD_CHEQUE_IMAGE, done in the cheque, nothing applied here). It needs no
 * statement, so it runs whatever BOOKS_RECONCILE_ENABLED says. The fingerprint is the cheque and its version, so a
 * dismissal holds until the cheque changes. Never its number, bank or account in the finding.
 */
export function r13Findings(cheques: readonly SnapCheque[]): DraftFinding[] {
  return [...cheques]
    .filter((c) => !c.hasImage)
    .sort((a, b) => a.id.localeCompare(b.id))
    .map((c) => ({
      rule: 'R13',
      confidence: 'SUGGESTED',
      subjectKey: `R13:c:${c.id}`,
      subjectOn: c.handedOn,
      refs: { receiptIds: [], expenseIds: [], candidates: [] },
      action: 'ADD_CHEQUE_IMAGE',
      actionArgs: { chequeId: c.id },
      fingerprintParts: [`cheque:${c.id}:${String(c.version)}`],
    }));
}
