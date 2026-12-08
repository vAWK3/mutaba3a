import type { Snapshot } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R9 (MUT-1409, epic MUT-1400): a business profile that is Later or has never been asked its business type gets one
 * SUGGESTED finding whose fix opens Business details. Nothing to apply on the server: the person answers there. It names no
 * record, so its fingerprint is the empty list and a dismissal holds until the profile answers and the finding goes.
 */
export function r9Findings(snapshot: Pick<Snapshot, 'taxIdentityOpen' | 'business'>): DraftFinding[] {
  if (!snapshot.business || !snapshot.taxIdentityOpen) return [];
  return [
    {
      rule: 'R9',
      confidence: 'SUGGESTED',
      subjectKey: 'R9:tax-identity',
      subjectOn: null,
      refs: { receiptIds: [], expenseIds: [], candidates: [] },
      action: 'OPEN_BUSINESS_DETAILS',
      actionArgs: {},
    },
  ];
}
