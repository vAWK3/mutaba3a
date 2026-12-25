import type { SourceRule, SourceType } from '../journal.js';
import { creditRule, paymentRule, receiptInvoiceRule, receivableRule, refundRule, writeOffRule } from './income.js';
import { chequeRule, conversionRule, ownWithdrawalRule } from './money.js';
import { billPaymentRule, billRule, expenseRule, supplierCreditRule } from './purchases.js';

/**
 * MUT-1282: every record that posts, and its rule. Issued documents, supplier credit applications, statement Confirms and
 * payslips are not here: they post through the records they create.
 */
export const POSTING_RULES = {
  receivable: receivableRule,
  receivable_write_off: writeOffRule,
  receivable_credit: creditRule,
  bill: billRule,
  supplier_credit: supplierCreditRule,
  expense: expenseRule,
  conversion: conversionRule,
  payment: paymentRule,
  receipt_invoice: receiptInvoiceRule,
  bill_payment: billPaymentRule,
  refund: refundRule,
  cheque: chequeRule,
  own_withdrawal: ownWithdrawalRule,
} satisfies Record<SourceType, SourceRule<never>>;
