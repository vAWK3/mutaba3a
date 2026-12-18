import type { Expense, UpdateExpenseRequest } from '../api/client';

/**
 * MUT-2206: the PATCH that puts an edited expense back: for every field the edit changed, the value it had before. Money
 * travels as amount and currency together (ADR-096); VAT as its treatment and rate; a field that was empty is cleared
 * (`null`). Fields the edit did not change are left out, so the server keeps them.
 */
export function revertBodyOf(before: Expense, changed: readonly string[]): UpdateExpenseRequest {
  const body: Record<string, unknown> = {};
  const was = before as unknown as Record<string, unknown>;
  for (const key of changed) {
    if (key === 'amount' || key === 'currency') {
      body.amount = before.amount;
      body.currency = before.currency;
    } else if (key === 'vat') {
      body.vat = before.vat ? { treatment: before.vat.treatment, rateBasisPoints: before.vat.rateBasisPoints } : null;
    } else if (key === 'occurredOn') {
      body.occurredOn = before.occurredOn;
    } else {
      body[key] = was[key] ?? null;
    }
  }
  return body as UpdateExpenseRequest;
}
