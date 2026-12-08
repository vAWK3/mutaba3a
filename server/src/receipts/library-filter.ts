import type { z } from 'zod';
import { assertIsoDate, validationError } from '../agreements/compose.js';
import type { ReceiptLibraryFilter } from '../repositories/ports.js';
import type { ReceiptListFilterSchema } from '../schemas.js';

/**
 * MUT-1335 (ADR-463): the library's query filter, checked, as the store's filter. Shared by the list and the zip of
 * "all matching" (MUT-1336), so both read the same receipts. Throws 400 naming the field.
 */
export function receiptLibraryFilter(q: z.infer<typeof ReceiptListFilterSchema>): ReceiptLibraryFilter {
  for (const field of ['uploadedFrom', 'uploadedTo', 'from', 'to', 'invoiceFrom', 'invoiceTo'] as const) {
    const day = q[field];
    if (day) assertIsoDate(day, field);
  }
  if (q.uploadedFrom && q.from && q.uploadedFrom !== q.from) throw validationError('CONFLICTING_FILTERS', '`from` is an alias of `uploadedFrom`; send one', { field: 'from' });
  if (q.uploadedTo && q.to && q.uploadedTo !== q.to) throw validationError('CONFLICTING_FILTERS', '`to` is an alias of `uploadedTo`; send one', { field: 'to' });
  const from = q.uploadedFrom ?? q.from;
  const to = q.uploadedTo ?? q.to;
  if (from && to && from > to) throw validationError('END_BEFORE_START', 'The upload range ends before it starts', { field: q.uploadedTo ? 'uploadedTo' : 'to' });
  if (q.invoiceFrom && q.invoiceTo && q.invoiceFrom > q.invoiceTo) throw validationError('END_BEFORE_START', '`invoiceTo` is before `invoiceFrom`', { field: 'invoiceTo' });
  if (q.invoice === 'none' && (q.invoiceFrom || q.invoiceTo)) throw validationError('CONFLICTING_FILTERS', '`invoice=none` lists receipts with no invoice date; it cannot take an invoice range', { field: 'invoice' });
  return {
    ...(q.filingStatus ? { filingStatus: q.filingStatus } : {}),
    ...(from ? { from } : {}),
    ...(to ? { to } : {}),
    ...(q.invoiceFrom ? { invoiceFrom: q.invoiceFrom } : {}),
    ...(q.invoiceTo ? { invoiceTo: q.invoiceTo } : {}),
    ...(q.invoice === 'none' ? { invoiceNone: true } : {}),
  };
}
