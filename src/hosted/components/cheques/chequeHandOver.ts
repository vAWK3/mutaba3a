import type { Currency } from '../../api/client';
import type { ChequeDraft } from './chequeForm';

/**
 * MUT-1827 (ADR-493, ux.md F3): the own-cheque card's "Record as a payment" hands its read cheque to the bill's Record
 * payment pane or to Log expense, which open on another URL. The draft waits here, in memory only (a reload drops it
 * and the pane opens as usual), until the pane that asked for it takes it. The photo was already uploaded and read
 * (`imageFileId`, `readId` stay on the draft); only the local preview is dropped, as the block that held it unmounts.
 */
export type ChequeHandOver = { kind: 'bill'; billId: string; draft: ChequeDraft } | { kind: 'expense'; draft: ChequeDraft; currency: Currency };

let waiting: ChequeHandOver | null = null;

/** The own cheque as a cheque the business pays with: made out to its payee, in a draft the issued block can show. */
export function issuedDraftOf(draft: ChequeDraft): ChequeDraft {
  return { ...draft, key: `h-${draft.key}`, drawerName: draft.payee, own: false, ownAccount: null, photoUrl: null };
}

export function handOverCheque(handOver: ChequeHandOver): void {
  waiting = handOver;
}

/** What waits for this bill's pane (or for a new expense), without taking it: a render may run twice. */
export function peekHandOver(kind: 'bill', billId: string): Extract<ChequeHandOver, { kind: 'bill' }> | null;
export function peekHandOver(kind: 'expense'): Extract<ChequeHandOver, { kind: 'expense' }> | null;
export function peekHandOver(kind: 'bill' | 'expense', billId?: string): ChequeHandOver | null {
  if (!waiting || waiting.kind !== kind) return null;
  return waiting.kind === 'bill' && waiting.billId !== billId ? null : waiting;
}

export function clearHandOver(): void {
  waiting = null;
}
