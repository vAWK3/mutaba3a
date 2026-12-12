import { trackPortal } from './portalAnalytics';

/**
 * MUT-1662 (contract 2.133.0, epic MUT-1401): won't be paid. `trackPortal` sends only where the person said yes (ADR-024).
 * Booleans and a closed list only; never an amount, a client, a reason or an invoice number.
 */
export function trackWriteOff(hasTaxInvoice: boolean, partial: boolean): void {
  void trackPortal('receivable_written_off', { has_tax_invoice: hasTaxInvoice, partial });
}

/** `undo`: the toast or the Written off drawer. `payment`: a payment reopened it (the phone and the API report it). */
export function trackWriteOffUndone(source: 'undo' | 'payment'): void {
  void trackPortal('receivable_write_off_undone', { source });
}
