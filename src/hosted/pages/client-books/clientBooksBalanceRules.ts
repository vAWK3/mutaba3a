import type { Schemas } from '../../api/client';
import { isZeroDecimal } from '../../format/DecimalAmount';

export type BooksBlock = Schemas['BooksBalanceBlock'];
export type LineKey = 'receivables' | 'billedWithoutTaxInvoice' | 'payables' | 'outputVat' | 'inputVat';

/**
 * MUT-2071 (Basel 2026-12-15, option A): the lines a currency shows, in the accountant register (glossary S9). Receivables
 * follow the books; Billed without a tax invoice only when not zero; an exempt dealer shows no VAT lines.
 */
export function booksLines(block: BooksBlock, vatExempt: boolean): LineKey[] {
  const lines: LineKey[] = ['receivables'];
  if (!isZeroDecimal(block.billedWithoutTaxInvoice)) lines.push('billedWithoutTaxInvoice');
  lines.push('payables');
  if (!vatExempt) lines.push('outputVat', 'inputVat');
  return lines;
}
