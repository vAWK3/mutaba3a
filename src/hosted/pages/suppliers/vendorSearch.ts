import { BILL_PANES, type BillPane } from '../../data/filters';
import type { VendorTab } from '../../data/entityHomes';

/** MUT-2251, MUT-2551: a supplier page's address: its tab, and the record open over it. */
export interface VendorSearch {
  tab?: Exclude<VendorTab, 'ledger'>;
  expense?: string;
  bill?: string;
  billPane?: BillPane;
  cheque?: string;
}

export function parseVendorSearch(raw: Record<string, unknown>): VendorSearch {
  const id = (v: unknown) => (typeof v === 'string' && v !== '' ? v : undefined);
  const tab = (['documents', 'bills', 'cheques', 'details'] as const).find((t) => t === raw.tab);
  const expense = id(raw.expense);
  const bill = id(raw.bill);
  const billPane = BILL_PANES.find((p) => p === raw.billPane);
  const cheque = id(raw.cheque);
  return { ...(tab ? { tab } : {}), ...(expense ? { expense } : {}), ...(bill ? { bill } : {}), ...(bill && billPane ? { billPane } : {}), ...(cheque ? { cheque } : {}) };
}
