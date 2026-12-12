import { trackPortal } from './portalAnalytics';

/**
 * MUT-1662 (contract 2.133.0, epic MUT-1401): won't be paid. `trackPortal` sends only where the person said yes (ADR-024).
 * Booleans and a closed list only; never an amount, a client, a reason or an invoice number.
 */
export function trackWriteOff(hasTaxInvoice: boolean, partial: boolean): void {
  void trackPortal('receivable_written_off', { has_tax_invoice: hasTaxInvoice, partial });
}

/** `undo`: the toast or the Written off drawer. A payment that reopens an item is the server's own event (`receivable_write_off_reopened`). */
export function trackWriteOffUndone(source: 'undo'): void {
  void trackPortal('receivable_write_off_undone', { source });
}
