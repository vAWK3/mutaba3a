import type { IsoDate } from '../dates.js';
import type { BillRecord, CreateExpenseInput } from '../repositories/ports.js';
import { billVatShare } from './vat-share.js';

/**
 * MUT-308 (B308-7, firm-books B5/D7/D9): the expense one allocation of a bill payment posts. Same day as the payment,
 * the allocated amount in the bill's currency, the bill's vendor (typed and linked), category and title, and the
 * payment's VAT share. The expense is what counts as spend; the bill never does. Pure: both stores call it in the
 * payment's transaction.
 */
export interface PostedExpenseInput extends CreateExpenseInput {
  billPaymentId: string;
  billId: string;
}

export interface Posting {
  /** The allocation's VAT share; null when the bill has no VAT recorded. */
  vatMinor: bigint | null;
  expense: PostedExpenseInput;
}

export interface PostingInput {
  bill: BillRecord;
  billPaymentId: string;
  paidOn: IsoDate;
  amountMinor: bigint;
  /** The VAT live (POSTED) payments already carried for this bill. */
  vatPostedBeforeMinor: bigint;
  createdByUserId: string;
}

export function postingFor(input: PostingInput): Posting {
  const { bill, amountMinor } = input;
  const hasVat = bill.vatTreatment !== null && bill.vatMinor !== null;
  const vatMinor = hasVat ? billVatShare({ grossMinor: bill.grossMinor, vatMinor: bill.vatMinor!, paidBeforeMinor: bill.paidMinor, vatPostedBeforeMinor: input.vatPostedBeforeMinor, amountMinor }) : null;
  return {
    vatMinor,
    expense: {
      organizationId: bill.organizationId,
      occurredOn: input.paidOn,
      amountMinor,
      currency: bill.currency,
      title: bill.title,
      vendor: bill.vendor,
      vendorId: bill.vendorId,
      categoryId: bill.categoryId,
      customerId: null,
      projectId: null,
      notes: null,
      createdByUserId: input.createdByUserId,
      vatTreatment: hasVat ? bill.vatTreatment : null,
      vatRateBasisPoints: hasVat ? bill.vatRateBasisPoints : null,
      netMinor: vatMinor === null ? null : amountMinor - vatMinor,
      vatMinor,
      allocationNumber: null,
      billPaymentId: input.billPaymentId,
      billId: bill.id,
    },
  };
}
