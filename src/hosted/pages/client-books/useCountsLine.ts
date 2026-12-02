import { useTp } from '../../../lib/i18n/plural';
import type { AccountantClientWithStats } from '../../api/client';

/** "12 invoices · 9 receipts", or null where the server sent no counts (an ended or locked book). */
export function useCountsLine(client: AccountantClientWithStats | null): string | null {
  const tp = useTp();
  if (!client || client.invoicesSince == null || client.receiptsSince == null) return null;
  return `${tp('hosted.desk.counts.invoices', client.invoicesSince)} · ${tp('hosted.desk.counts.receipts', client.receiptsSince)}`;
}
