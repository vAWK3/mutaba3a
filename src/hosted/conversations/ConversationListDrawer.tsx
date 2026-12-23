import { QuestionLabel } from '../inquiries/QuestionLabel';
import { Navigate } from '@tanstack/react-router';
import { useT } from '../../lib/i18n/core';
import { omitShellOverlay } from '../data/filters';
import { Drawer } from '../components/Drawer';
import { QueryView, Skeleton } from '../components/QueryView';
import { useWhenText } from '../support/useWhenText';
import { useConversationDrawers } from './useConversationDrawers';
import { useProfileConversations, useStartConversation } from './useConversations';

/**
 * MUT-1712 (alternative A): a profile's conversations, shown only when it has 2+ accountants (one opens straight in its
 * drawer). MUT-1732: an active accountant with no conversation yet is a row by name that starts it. Name, time, a dot and bold for unread, «انتهى الوصول» for an ended one; a row opens the conversation.
 */
export function ConversationListDrawer({ profileId, onClose }: { profileId: string; onClose: () => void }) {
  const t = useT();
  const when = useWhenText();
  const drawers = useConversationDrawers();
  const list = useProfileConversations(profileId);
  const start = useStartConversation();
  const startable = list.data?.startable ?? [];
  const only = list.data?.threads.length === 1 && startable.length === 0 && !list.data.threads[0]?.inquiry ? list.data.threads[0] : undefined;
  // One accountant: no list, straight into the conversation.
  if (only) return <Navigate to="." search={((prev: Record<string, unknown>) => ({ ...omitShellOverlay(prev), thread: only.id })) as never} replace />;
  return (
    <Drawer title={t('hosted.msg.client.title')} onClose={onClose} closeLabel={t('common.close')}>
      <QueryView queries={[list]} data={list.data} loading={<Skeleton rows={3} />} isEmpty={(data) => data.threads.length + data.startable.length === 0} empty={<p className="hp-muted">{t('hosted.msg.client.empty')}</p>}>
        {(data) => (
          <ul className="hp-msg-list" data-testid="conversation-list">
            {data.threads.map((thread) => (
              <li key={thread.id} className="hp-msg-row">
                <button type="button" className="hp-msg-row-main" onClick={() => (thread.inquiry ? drawers.openInquiry(profileId, thread.id, 'client') : drawers.openThread(thread.id, 'list'))}>
                  <span className="hp-msg-row-name" dir="auto">
                    {thread.unread && <span className="hp-msg-dot" role="img" aria-label={t('hosted.msg.client.unread')} />}
                    {thread.accountantName ?? t('hosted.msg.client.title')}
                    {thread.inquiry && <QuestionLabel inquiry={thread.inquiry} side="client" threadId={thread.id} />}
                  </span>
                  <span className="hp-muted">{thread.state === 'ended' ? t('hosted.conv.ended') : when.listed(thread.lastMessageAt)}</span>
                </button>
              </li>
            ))}
            {data.startable.map((accountant) => (
              <li key={accountant.grantId} className="hp-msg-row">
                <button type="button" className="hp-msg-row-main" disabled={start.isPending} onClick={() => start.mutate({ profileId, grantId: accountant.grantId, place: 'list' })} data-testid="conversation-start">
                  <span className="hp-msg-row-name" dir="auto">
                    {accountant.accountantName ?? t('hosted.msg.client.title')}
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </Drawer>
  );
}
