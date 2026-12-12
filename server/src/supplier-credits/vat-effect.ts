import type { SupplierCreditApplicationRecord, SupplierCreditRecord } from '../repositories/ports.js';

/**
 * MUT-1800 (plan T8): the VAT seam for supplier credits. What a credit applied to a bill or an expense does to input
 * VAT is decision D2, pending the pilot accountant (MUT-1811). Until then it does nothing: the VAT summary calls this
 * and adds nothing, so MUT-1811 is a change to this body alone, pinned by its test.
 */
export type SupplierCreditVatEffect = { kind: 'NONE' };

export function supplierCreditVatEffect(credit: SupplierCreditRecord, application: SupplierCreditApplicationRecord): SupplierCreditVatEffect {
  void credit;
  void application;
  return { kind: 'NONE' };
}
