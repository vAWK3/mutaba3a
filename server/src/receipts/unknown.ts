import type { ExpenseReceiptRecord, ReceiptParty, ReceiptSuggestion, SuggestedField } from '../repositories/ports.js';

/** MUT-2547: a receipt goes back to To review, in Waiting for you: what a person didn't know before is asked again. */
export function backToReview(r: Pick<ExpenseReceiptRecord, 'unknownAt'>): Pick<ExpenseReceiptRecord, 'filingStatus' | 'unknownAt'> {
  // The key only when it was set: a local-mode record keeps the local records format.
  return { filingStatus: 'TO_REVIEW', ...(r.unknownAt ? { unknownAt: null } : {}) };
}

const said = (value: string): SuggestedField<string> => ({ value, source: 'vendor', confidence: 1 });

/**
 * MUT-2547: the suggestion with the party a person chose. The name always replaces what was read; the number and the
 * phone only when given (null clears one that belongs to somebody else). Everything else read stays.
 */
export function withParty(stored: ReceiptSuggestion | null | undefined, party: ReceiptParty): ReceiptSuggestion {
  const next: ReceiptSuggestion = { ...(stored ?? { readerVersion: 'person' }), vendorName: said(party.name) };
  for (const [key, value] of [['registrationNo', party.registrationNo], ['phone', party.phone]] as const) {
    if (value) next[key] = said(value);
    else if (value === null) delete next[key];
  }
  return next;
}
