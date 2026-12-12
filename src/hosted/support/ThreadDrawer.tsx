import { useEffect, useRef, useState } from 'react';
import { useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { ApiError } from '../api/client';
import { trackSupport } from '../analytics/portalAnalytics';
import { Drawer } from '../components/Drawer';
import { QueryView } from '../components/QueryView';
import { ME_KEY } from '../session/me';
import type { SupportCategory } from './categories';
import { ReplyComposer } from './ReplyComposer';
import { CallOffer } from './CallOffer';
import { supportApi, type SupportMessage, type SupportThread } from './supportApi';
import { SUPPORT_KEY, THREAD_POLL_MS, supportThreadKey } from './useSupport';
import { useWhenText } from './useWhenText';
import './support.css';

/**
 * MUT-1384 (AC12, AC13): one of the person's questions in a drawer over the page (`?thread=<id>`). The person writes at
 * the reading start, the team across, named «دعم MTB3A» unless the desk sends a staff name. Opening it marks the latest
 * reply seen, once. While open it asks again on focus and every minute; a new reply rises in, no toast. A closed thread
 * offers Ask again with the same topic. Someone else's or an unknown id goes to Your questions.
 */

const SYSTEM_LINES: Record<string, string> = { attachment_dropped: 'hosted.support.system.attachmentDropped' };

export interface ThreadDrawerProps {
  id: string;
  onClose: () => void;
  onAskAgain: (category: SupportCategory) => void;
  onNotFound: () => void;
}

export function ThreadDrawer({ id, onClose, onAskAgain, onNotFound }: ThreadDrawerProps) {
  const t = useT();
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: supportThreadKey(id), queryFn: ({ signal }) => supportApi.get(id, signal), retry: false, refetchInterval: THREAD_POLL_MS, refetchOnWindowFocus: true });
  const missing = query.error instanceof ApiError && query.error.status === 404;

  useEffect(() => {
    if (missing) onNotFound();
  }, [missing, onNotFound]);

  // Seen once per opening, when the thread first shows; the dot and the bold row clear with it.
  const seen = useRef(false);
  const thread = query.data;
  useEffect(() => {
    if (!thread || seen.current) return;
    seen.current = true;
    if (thread.unread) trackSupport('support_reply_seen', {});
    void supportApi
      .seen(id)
      .then(() => Promise.all([queryClient.invalidateQueries({ queryKey: ME_KEY }), queryClient.invalidateQueries({ queryKey: [...SUPPORT_KEY, 'threads'] })]))
      .catch(() => undefined);
  }, [thread, id, queryClient]);

  if (missing) return null;
  return (
    <Drawer title={thread ? t(`hosted.support.cat.${thread.category}`) : t('hosted.support.questions.title')} onClose={onClose} closeLabel={t('common.close')} footer={thread && <ThreadFooter thread={thread} onAskAgain={onAskAgain} />}>
      <QueryView queries={[query]} data={thread}>
        {(loaded) => <Messages thread={loaded} />}
      </QueryView>
    </Drawer>
  );
}

function Messages({ thread }: { thread: SupportThread }) {
  const t = useT();
  const when = useWhenText();
  // The messages there at first sight; anything after them arrived while the drawer was open (AC13).
  const [first] = useState(() => new Set(thread.messages.map((message) => message.id)));
  return (
    <div className="hp-support-thread">
      {thread.messages.map((message) => (
        <Bubble key={message.id} message={message} threadId={thread.id} fresh={!first.has(message.id)} />
      ))}
      {thread.status === 'open' && <p className="hp-support-replyby">{t('hosted.support.received.replyBy', { when: when.replyBy(thread.replyBy) })}</p>}
    </div>
  );
}

function Bubble({ message, threadId, fresh }: { message: SupportMessage; threadId: string; fresh: boolean }) {
  const t = useT();
  if (message.from === 'system') {
    const key = SYSTEM_LINES[message.body];
    return key ? <p className="hp-support-system">{t(key)}</p> : null;
  }
  const team = message.from === 'staff';
  const classes = ['hp-support-bubble', team ? 'hp-support-bubble--team' : 'hp-support-bubble--you', fresh ? 'hp-support-bubble--new' : null].filter(Boolean).join(' ');
  return (
    <div className={classes}>
      <span className={team ? 'hp-support-bubble-by' : 'hp-support-bubble-by sr-only'}>{team ? (message.staffName ?? t('hosted.support.team')) : t('hosted.support.thread.you')}</span>
      <span dir="auto">{message.body}</span>
      {message.call && <CallOffer call={message.call} threadId={threadId} />}
    </div>
  );
}

function ThreadFooter({ thread, onAskAgain }: { thread: SupportThread; onAskAgain: (category: SupportCategory) => void }) {
  const t = useT();
  if (thread.status === 'closed') {
    return (
      <div className="drawer-footer-right hp-support-askagain">
        <Button variant="primary" onClick={() => onAskAgain(thread.category)}>
          {t('hosted.support.thread.askAgain')}
        </Button>
      </div>
    );
  }
  return <Composer threadId={thread.id} />;
}

function Composer({ threadId }: { threadId: string }) {
  const t = useT();
  const queryClient = useQueryClient();
  return (
    <ReplyComposer
      label={t('hosted.support.thread.reply')}
      send={async (body, key) => {
        const updated = await supportApi.write(threadId, body, key);
        queryClient.setQueryData(supportThreadKey(threadId), updated);
        void queryClient.invalidateQueries({ queryKey: [...SUPPORT_KEY, 'threads'] });
      }}
    />
  );
}
