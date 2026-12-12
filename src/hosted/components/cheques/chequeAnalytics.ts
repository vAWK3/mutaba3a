import { trackPortal } from '../../analytics/portalAnalytics';
import { anyOtherBank, anyPostDated, fieldsEdited, fieldsRead, type ChequeDraft } from './chequeForm';

/**
 * MUT-1415 (AC10): what a save of cheques counts. `cheque_recorded` is one event per save (a bundle is one) and says
 * whether the cheques were read from a photo or typed; `cheque_read` follows when any was read, with how many fields the
 * readings filled and how many the person then changed. Counts and closed lists only: never a number, bank, branch,
 * account, name or amount (the contract guard drops anything else).
 */
export function trackChequesSaved(drafts: readonly ChequeDraft[], place: 'income' | 'owed' | 'bundle' | 'cheques' | 'bill_payment' | 'expense', handedOn: string, on?: 'bill_payment' | 'expense', readDiffered?: boolean, paysOwed = false): void {
  const scanned = drafts.some((d) => d.source === 'scan');
  const issued = on !== undefined;
  const direction = issued ? 'issued' : 'received';
  void trackPortal('cheque_recorded', { direction, source: scanned ? 'scan' : 'manual', count: drafts.length, post_dated: anyPostDated(drafts, handedOn), place, ...(issued ? {} : { other_bank: anyOtherBank(drafts), pays_owed: paysOwed }), ...(issued ? { on, ...(readDiffered !== undefined ? { read_differed: readDiffered } : {}) } : {}) });
  if (scanned) void trackPortal('cheque_read', { fields_read: fieldsRead(drafts), fields_edited: fieldsEdited(drafts), direction });
}
