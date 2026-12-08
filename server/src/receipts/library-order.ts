import type { ReceiptSort } from '../repositories/ports.js';

/**
 * MUT-1335: the receipts library's orders, as one comparator (the memory store's, and the rule Prisma's keyset
 * mirrors). Absent sort = newest upload first by (createdAt, id). An invoice order puts receipts with no invoice date
 * last in both directions, ties by (createdAt, id) in the same direction.
 */
export interface OrderKey {
  createdAt: Date;
  id: string;
  invoiceOn: string | null;
}

function byUpload(a: OrderKey, b: OrderKey): number {
  const t = a.createdAt.getTime() - b.createdAt.getTime();
  if (t !== 0) return t;
  return a.id < b.id ? -1 : a.id > b.id ? 1 : 0;
}

/** Negative when `a` comes first. */
export function compareInLibrary(sort: ReceiptSort | undefined, a: OrderKey, b: OrderKey): number {
  if (!sort) return -byUpload(a, b);
  const direction = sort === 'invoice_asc' ? 1 : -1;
  if (a.invoiceOn !== b.invoiceOn) {
    if (a.invoiceOn === null) return 1;
    if (b.invoiceOn === null) return -1;
    return direction * (a.invoiceOn < b.invoiceOn ? -1 : 1);
  }
  return direction * byUpload(a, b);
}
