import { useT } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import { isolate } from '../pages/sharing/sharingRules';
import { isReminderKind, type NotificationItem } from './notificationRules';

/** The row lines Basel approved (MUT-2061 copy, 2026-12-16); the accountant's name is the only data in them. The bell and News (MUT-2542) say the same. */
export function useNotificationTitle(): (item: NotificationItem) => string {
  const t = useT();
  const tp = useTp();
  return (item) => {
    const accountant = isolate(item.subject ?? '');
    if (item.kind === 'request') return t('hosted.invites.request.title', { name: accountant }).trim();
    if (item.kind === 'message') return t('hosted.notifications.message', { accountant });
    if (item.kind === 'inquiry') return t('hosted.notifications.inquiry', { accountant });
    // MUT-2606: the receipt behind a "Receipts read" row is gone
    if (item.target.deleted) return t('hosted.notifications.receiptDeleted');
    // MUT-2525: counts only; never an amount or the reason
    if (item.reminderKind === 'approvals_waiting') return tp('hosted.notifications.reminder.approvals_waiting', item.count ?? 1);
    if (item.reminderKind === 'expense_decided') return item.decision === 'REJECTED' ? t('hosted.notifications.reminder.expense_returned') : tp('hosted.notifications.reminder.expense_approved', item.count ?? 1);
    // MUT-2523: how many arrived, never a supplier or an amount
    if (item.reminderKind === 'invoices_arrived') return tp('hosted.notifications.reminder.invoices_arrived', item.count ?? 1);
    // period_ready goes to the accountant: the client is the row's profile (Basel's line, 2026-12-16)
    if (isReminderKind(item.reminderKind)) return t(`hosted.notifications.reminder.${item.reminderKind}`, { accountant, quote: accountant, client: isolate(item.profileName ?? '') });
    return '';
  };
}
