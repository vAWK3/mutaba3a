import type { HostedExpenseFormValues } from './useHostedExpenseForm';

/**
 * MUT-574: the allocation check's "Add as expense" hands what the Tax Authority reported (and the invoice the person
 * uploaded) to the new-expense drawer, which opens on another URL state. Modelled on `cheques/chequeHandOver`: the
 * values wait here, in memory only (a reload drops them and the drawer opens as usual), until the drawer takes them.
 */
export interface ExpensePrefill {
  values: Partial<HostedExpenseFormValues>;
  /** The supplier's registration number, sent as `vendorDetails.registrationNo` so the supplier matches. */
  registrationNo: string | null;
  /** The nine digits; the form's field holds them too, this is what the post-save check and the events read. */
  allocationNumber: string;
  /** The library receipt the person uploaded, filed onto the expense once it exists. */
  receiptId: string | null;
  entry: 'more';
  /** A scanned sum differed from the reported one (`allocation_number_filled.read_differed`). */
  readDiffered: boolean;
}

let waiting: ExpensePrefill | null = null;

export function handOverExpensePrefill(prefill: ExpensePrefill): void {
  waiting = prefill;
}

/** What waits for the new-expense drawer, without taking it: a render may run twice. */
export function peekExpensePrefill(): ExpensePrefill | null {
  return waiting;
}

export function clearExpensePrefill(): void {
  waiting = null;
}
