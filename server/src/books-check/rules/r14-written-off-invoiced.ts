import type { SnapWrittenOff } from '../types.js';
import type { DraftFinding } from './draft.js';

/**
 * R14 (MUT-1662, ADR-537): the person wrote off an owed item for which a tax invoice was issued. The write-off touches no
 * document, so the VAT stays on the invoice: the accountant needs to know (bad-debt relief, or a credit note). One
 * SUGGESTED finding per item, on the day of the write-off; its fix opens the Written off list. Nothing to apply on the
 * server. Never an amount in a log; the args carry ids and field values for the row to draw.
 */
export function r14Findings(items: readonly SnapWrittenOff[]): DraftFinding[] {
  return items.map((w) => ({
    rule: 'R14',
    confidence: 'SUGGESTED',
    subjectKey: `R14:w:${w.id}`,
    subjectOn: w.writtenOffOn,
    refs: { receiptIds: [], expenseIds: [], candidates: [] },
    action: 'OPEN_WRITTEN_OFF',
    actionArgs: { receivableId: w.id, amountMinor: w.amountMinor.toString(), currency: w.currency, writtenOffOn: w.writtenOffOn, taxInvoiceNumber: w.taxInvoiceNumber, customerName: w.customerName },
  }));
}
