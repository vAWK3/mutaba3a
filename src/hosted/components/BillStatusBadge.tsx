/* eslint-disable react-refresh/only-export-components */
import { Badge, type BadgeVariant } from '../../components/ui/Badge';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { Bill } from '../api/client';
import { billTone, daysBetween, type BillTone } from '../data/billRules';

/**
 * A bill's state pill (MUT-309, DR7 as the brief's D3 adjusts it): rose for overdue ("10 days late"), butter for due
 * today or within seven days ("Due in 3 days"), neutral for partly paid, mint for paid. An unpaid bill due later has no
 * pill, and `always` shows "Unpaid" for it where the drawer needs a state. The words carry the meaning.
 */
const VARIANT: Record<Exclude<BillTone, 'open'>, BadgeVariant> = { overdue: 'overdue', dueToday: 'warning', dueSoon: 'warning', partial: 'neutral', paid: 'paid' };

/** The pill's variant, tone and words for a bill, or null where it has none (an unpaid bill due later, unless `always`). */
export function useBillBadge(bill: Pick<Bill, 'status' | 'dueDate' | 'paid' | 'outstanding'>, today: string, always = false): { variant: BadgeVariant; tone: BillTone; label: string } | null {
  const { t } = useLanguage();
  const tp = useTp();
  const tone = billTone(bill, today);
  if (tone === 'open') return always ? { variant: 'neutral', tone, label: t('hosted.bills.state.UNPAID') } : null;
  const days = daysBetween(today, bill.dueDate);
  const label =
    tone === 'overdue'
      ? tp('hosted.bills.due.late', -days)
      : tone === 'dueToday'
        ? t('hosted.bills.due.today')
        : tone === 'dueSoon'
          ? tp('hosted.bills.due.inDays', days)
          : tone === 'partial'
            ? t('hosted.bills.state.PARTIAL')
            : t('hosted.bills.state.SETTLED');
  return { variant: VARIANT[tone], tone, label };
}

export function BillStatusBadge({ bill, today, always = false }: { bill: Pick<Bill, 'status' | 'dueDate' | 'paid' | 'outstanding'>; today: string; always?: boolean }) {
  const badge = useBillBadge(bill, today, always);
  if (!badge) return null;
  return (
    <Badge variant={badge.variant} size="sm" data-tone={badge.tone === 'open' ? undefined : badge.tone}>
      {badge.label}
    </Badge>
  );
}
