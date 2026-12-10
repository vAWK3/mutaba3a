import { validationError } from '../agreements/compose.js';
import type { IssuedCheque, PaymentMethod } from '../repositories/ports.js';

/**
 * MUT-1448 (ADR-480, MUT-1417 D5): a receipt or an invoice-receipt for a cheque must carry the cheque's number, bank,
 * branch and maturity date (Income Tax book-keeping rules §5(ב)). MUT-1443 (ADR-493): with the cheque's details a
 * CHEQUE line is issuable; without them it is still refused before anything is numbered or posted. CARD prints as a card.
 */
export function assertIssuablePaymentMethod(method: PaymentMethod | null | undefined, cheque?: IssuedCheque | null): void {
  if (method === 'CHEQUE' && !cheque) {
    throw validationError('CHEQUE_DETAILS_REQUIRED', 'A receipt for a cheque needs the cheque’s number, bank, branch and date', { field: 'payment.method' });
  }
}
