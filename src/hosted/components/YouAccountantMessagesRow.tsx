import { useT } from '../../lib/i18n/core';
import { useReceivedMessages } from '../data/accountantMessageQueries';
import { RowNavLink } from './YouRows';

/** MUT-984 (design A), MUT-1658: «من محاسبك» is a row of Settings after Notifications, with the unread count; only for a person who has received a message. */
export function YouAccountantMessagesRow() {
  const t = useT();
  const list = useReceivedMessages();
  if (!list.data || list.data.items.length === 0) return null;
  return <RowNavLink label={t('hosted.msg.client.title')} sub={list.data.unread > 0 ? `${t('hosted.msg.client.unread')} · ${list.data.unread}` : undefined} to="/messages" />;
}
