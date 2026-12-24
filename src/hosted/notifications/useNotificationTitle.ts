import { useT } from '../../lib/i18n/core';
import { isolate } from '../pages/sharing/sharingRules';
import { isReminderKind, type NotificationItem } from './notificationRules';

/** The row lines Basel approved (MUT-2061 copy, 2026-12-16); the accountant's name is the only data in them. The bell and News (MUT-2542) say the same. */
export function useNotificationTitle(): (item: NotificationItem) => string {
  const t = useT();
  return (item) => {
    const accountant = isolate(item.subject ?? '');
    if (item.kind === 'request') return t('hosted.invites.request.title', { name: accountant }).trim();
    if (item.kind === 'message') return t('hosted.notifications.message', { accountant });
    if (item.kind === 'inquiry') return t('hosted.notifications.inquiry', { accountant });
    // period_ready goes to the accountant: the client is the row's profile (Basel's line, 2026-12-16)
    if (isReminderKind(item.reminderKind)) return t(`hosted.notifications.reminder.${item.reminderKind}`, { accountant, quote: accountant, client: isolate(item.profileName ?? '') });
    return '';
  };
}
