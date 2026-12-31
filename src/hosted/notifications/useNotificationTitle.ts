import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { formatMonth } from '../format/ledger';
import { isolate } from '../pages/sharing/sharingRules';
import { isolateAmount } from '../../lib/utils';
import type { Currency } from '../api/client';
import { formatDecimal } from '../format/DecimalAmount';
import { minorStringToDecimal } from '../format/minor';
import { isReminderKind, moneyTitleKey, type NotificationItem } from './notificationRules';

/**
 * The row lines Basel approved (MUT-2061 copy, 2026-12-16), and since MUT-2619 the ones that name the money. The bell and
 * News (MUT-2542) say the same.
 */
export function useNotificationTitle(): (item: NotificationItem) => string {
  const { t, language } = useLanguage();
  const tp = useTp();
  return (item) => {
    const accountant = isolate(item.subject ?? '');
    if (item.kind === 'request') return t('hosted.invites.request.title', { name: accountant }).trim();
    if (item.kind === 'message') return t('hosted.notifications.message', { accountant });
    if (item.kind === 'inquiry') return t('hosted.notifications.inquiry', { accountant });
    // MUT-2606: the receipt behind a "Receipts read" row is gone
    if (item.target.deleted) return t('hosted.notifications.receiptDeleted');
    // MUT-2619: several receipts read together say how many, never one of their amounts
    if (item.reminderKind === 'receipts_ready' && (item.count ?? 1) > 1) return tp(`hosted.notifications.money.${item.money ? 'toReviewCount' : 'readCount'}`, item.count!);
    const moneyKey = item.money ? moneyTitleKey(item.money) : null;
    if (item.money && moneyKey) {
      const { amountMinor, currency, party } = item.money;
      const amount = amountMinor !== null && currency !== null ? isolateAmount(formatDecimal(minorStringToDecimal(amountMinor, currency as Currency), currency as Currency, language)) : '';
      return t(moneyKey, { amount, party: isolate(party ?? '') });
    }
    // MUT-2525: counts only; never an amount or the reason
    if (item.reminderKind === 'approvals_waiting') return tp('hosted.notifications.reminder.approvals_waiting', item.count ?? 1);
    if (item.reminderKind === 'expense_decided') return item.decision === 'REJECTED' ? t('hosted.notifications.reminder.expense_returned') : tp('hosted.notifications.reminder.expense_approved', item.count ?? 1);
    // MUT-2523: how many arrived, never a supplier or an amount
    if (item.reminderKind === 'invoices_arrived') return tp('hosted.notifications.reminder.invoices_arrived', item.count ?? 1);
    // period_ready goes to the accountant: the client is the row's profile (Basel's line, 2026-12-16)
    // MUT-2575: the client and the month (the subject, YYYY-MM)
    if (item.reminderKind === 'payroll_hours_filed') return t('hosted.notifications.reminder.payroll_hours_filed', { client: isolate(item.profileName ?? ''), month: item.subject ? formatMonth(item.subject, language) : '' });
    // MUT-2696: the client and how it was answered, in the push's words
    if (item.reminderKind === 'document_request_answered') return t(`hosted.notifications.reminder.document_request_${item.answer === 'DECLINED' ? 'declined' : 'arrived'}`, { client: isolate(item.profileName ?? '') });
    if (isReminderKind(item.reminderKind)) return t(`hosted.notifications.reminder.${item.reminderKind}`, { accountant, quote: accountant, client: isolate(item.profileName ?? '') });
    return '';
  };
}
