import type { ReceiptDetail } from '../api/client';
import type { HostedExpenseFormValues } from '../components/expenseForm/useHostedExpenseForm';

/**
 * MUT-1080 (contract 2.40.0): what the dashboard needs from an approval, and nothing identifying: `source` (email or
 * upload), `edited` (the person changed a field the receipt had read) and, for an emailed receipt, `hours_to_approval`
 * (whole hours from its arrival to now, never a date).
 */
export function approvalFacts(
  receipt: Pick<ReceiptDetail, 'source' | 'createdAt'>,
  read: Partial<HostedExpenseFormValues>,
  approved: HostedExpenseFormValues,
  now: number = Date.now(),
): { source: 'email' | 'upload'; edited: boolean; hours_to_approval?: number } {
  const source = receipt.source === 'email' ? 'email' : 'upload';
  const edited = (Object.keys(read) as (keyof HostedExpenseFormValues)[]).some((name) => read[name] !== undefined && approved[name] !== read[name]);
  if (source !== 'email') return { source, edited };
  return { source, edited, hours_to_approval: Math.max(0, Math.round((now - Date.parse(receipt.createdAt)) / 3_600_000)) };
}
