import { useEffect, useRef } from 'react';
import { Link, useNavigate } from '@tanstack/react-router';
import { getLocale, useLanguage } from '../../../lib/i18n/core';
import { ApiError } from '../../api/client';
import { trackAccountantMessage } from '../../analytics/accountantMessageAnalytics';
import { QueryView, Skeleton } from '../../components/QueryView';
import { Scene } from '../../components/Scene';
import { ConversationsRedirect } from '../../conversations/ConversationsRedirect';
import { useConversationsOn } from '../../conversations/useConversations';
import { useMarkMessageRead, useReceivedMessage, useReceivedMessages } from '../../data/accountantMessageQueries';

/**
 * MUT-984 (design A): the client's "From your accountant" (`/messages`, and `/messages/<id>` for the email's link): the
 * newest first, an unread dot, and the message in text with line breaks only: no reply box, no composer, no links made.
 * Opening a message marks it read. Beside the list on a wide screen; on a phone the message replaces the list.
 */
/** Messages pressed in the list this page view (the route changes, so the page remounts): their open counts as "list", any other as the email's link. */
const openedFromList = new Set<string>();

/** MUT-1712: with ACCOUNTANT_THREADS on the page is gone; the address lands on the conversation door. */
export function AccountantMessagesPage({ id }: { id: string | null }) {
  return useConversationsOn() ? <ConversationsRedirect /> : <LegacyMessagesPage id={id} />;
}

function LegacyMessagesPage({ id }: { id: string | null }) {
  const { t, language } = useLanguage();
  const list = useReceivedMessages();
  const dateOf = (iso: string) => new Intl.DateTimeFormat(getLocale(language), { dateStyle: 'medium' }).format(new Date(iso));
  const navigate = useNavigate();
  return (
    <div className={`hp-msg-client${id ? ' hp-msg-client--open' : ''}`} data-testid="client-messages">
      <h1 className="hp-msg-client-title">{t('hosted.msg.client.title')}</h1>
      <div className="hp-msg-client-body">
        <div className="hp-msg-client-list">
          <QueryView queries={[list]} data={list.data ?? undefined} loading={<Skeleton rows={4} />} isEmpty={(data) => data.items.length === 0} empty={<Empty />}>
            {(data) => (
              <ul className="hp-msg-list">
                {data.items.map((item) => (
                  <li key={item.id} className="hp-msg-row" data-testid="client-message-row" aria-current={item.id === id || undefined}>
                    <button type="button" className="hp-msg-row-main" onClick={() => {
                      openedFromList.add(item.id);
                      void navigate({ to: '/messages/$id', params: { id: item.id } });
                    }}>
                      <span className="hp-msg-row-name" dir="auto">
                        {item.readAt === null && <span className="hp-msg-dot" role="img" aria-label={t('hosted.msg.client.unread')} data-testid="unread-dot" />}
                        {item.accountantName}
                      </span>
                      <span className="hp-muted">{dateOf(item.createdAt)}</span>
                      <span className="hp-muted hp-msg-snippet" dir="auto">
                        {item.body}
                      </span>
                    </button>
                  </li>
                ))}
              </ul>
            )}
          </QueryView>
        </div>
        {id && <MessageDetail key={id} id={id} source={openedFromList.has(id) ? 'list' : 'email'} />}
      </div>
    </div>
  );
}

function Empty() {
  const { t } = useLanguage();
  return (
    <div className="hp-msg-empty">
      <Scene name="client-books-empty" size={96} />
      <p>{t('hosted.msg.client.empty')}</p>
    </div>
  );
}

function MessageDetail({ id, source }: { id: string; source: 'email' | 'list' }) {
  const { t, language } = useLanguage();
  const message = useReceivedMessage(id);
  const read = useMarkMessageRead();
  const marked = useRef(false);
  useEffect(() => {
    if (!message.data || marked.current) return;
    marked.current = true;
    trackAccountantMessage('client_acct_msg_opened', { source });
    if (message.data.readAt === null) read.mutate(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps -- once per opened message
  }, [message.data, id]);
  const gone = message.error instanceof ApiError && message.error.status === 404;
  return (
    <article className="hp-msg-client-detail hp-card" data-testid="client-message">
      <Link to="/messages" className="hp-msg-client-back">
        {t('hosted.msg.client.back')}
      </Link>
      {gone ? (
        <p className="hp-muted">{t('hosted.msg.client.gone')}</p>
      ) : (
        <QueryView queries={[message]} data={message.data} loading={<Skeleton rows={2} />}>
          {(data) => (
            <>
              <h2 dir="auto">{data.accountantName}</h2>
              <p className="hp-muted">{new Intl.DateTimeFormat(getLocale(language), { dateStyle: 'medium' }).format(new Date(data.createdAt))}</p>
              <p className="hp-msg-text" dir="auto">
                {data.body}
              </p>
            </>
          )}
        </QueryView>
      )}
    </article>
  );
}
