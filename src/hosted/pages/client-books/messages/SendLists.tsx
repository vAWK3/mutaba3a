import { useState } from 'react';
import { Button } from '../../../../components/ui/Button';
import { getLocale, useLanguage } from '../../../../lib/i18n/core';
import type { Language } from '../../../../lib/i18n/types';
import { ApiError, type MessageBodies, type MessageSend } from '../../../api/client';
import { trackAccountantMessage } from '../../../analytics/accountantMessageAnalytics';
import { Drawer } from '../../../components/Drawer';
import { InPlaceConfirm } from '../../../components/InPlaceConfirm';
import { QueryView, Skeleton } from '../../../components/QueryView';
import { Scene } from '../../../components/Scene';
import { useCancelMessageSend, useMessageSend, useMessageSends, useRetryMessage } from '../../../data/accountantMessageQueries';
import { CLOCK_24H } from '../../../format/dates';
import { jerusalemClock } from './messageRules';

/** A send's time as the accountant reads it: the day (Levantine months) and the hour, Jerusalem time. */
const whenOf = (iso: string, language: Language): string => new Intl.DateTimeFormat(getLocale(language), { dateStyle: 'medium', timeStyle: 'short', timeZone: 'Asia/Jerusalem', ...CLOCK_24H }).format(new Date(iso));

const snippetOf = (bodies: MessageBodies, language: Language): string => bodies[language as keyof MessageBodies] ?? bodies.ar ?? bodies.en ?? bodies.he ?? '';

function SendRow({ send, children, onOpen }: { send: MessageSend; children?: React.ReactNode; onOpen?: () => void }) {
  const { t, language } = useLanguage();
  const main = (
    <>
      <span className="hp-msg-row-name" dir="auto">
        {snippetOf(send.bodies, language)}
      </span>
      <span className="hp-muted">
        {whenOf(send.scheduledFor, language)} · {t('hosted.msg.list.clients', { n: send.recipientCount })}
        {send.status !== 'SENT' && send.status !== 'SCHEDULED' ? ` · ${t(`hosted.msg.status.${send.status}`)}` : ''}
        {send.status === 'SENDING' && send.holdUntil ? ` · ${t('hosted.msg.send.hold', { time: jerusalemClock(send.holdUntil) })}` : ''}
      </span>
    </>
  );
  return (
    <li className="hp-msg-row" data-testid="send-row">
      {onOpen ? (
        <button type="button" className="hp-msg-row-main" onClick={onOpen}>
          {main}
        </button>
      ) : (
        <div className="hp-msg-row-main">{main}</div>
      )}
      {children}
    </li>
  );
}

/** Scheduled: the next first; Cancel asks in the row, and the send leaves the list. */
export function ScheduledList() {
  const { t } = useLanguage();
  const sends = useMessageSends('scheduled');
  const cancel = useCancelMessageSend();
  const [asking, setAsking] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);
  return (
    <QueryView queries={[sends]} data={sends.data} loading={<Skeleton rows={3} />} isEmpty={(d) => d.items.length === 0} empty={<ListEmpty text={t('hosted.msg.scheduled.empty')} />}>
      {(data) => (
        <>
          {failed && (
            <div className="hp-banner hp-banner-error" role="alert">
              <span>{t('hosted.msg.cancel.failed')}</span>
            </div>
          )}
          <ul className="hp-msg-list">
            {[...data.items]
              .sort((a, b) => a.scheduledFor.localeCompare(b.scheduledFor))
              .map((send) =>
                asking === send.id ? (
                  <li key={send.id} className="hp-msg-row" data-testid="send-row">
                    <InPlaceConfirm
                      appearance="row"
                      message={t('hosted.msg.cancel.confirm')}
                      cancelLabel={t('hosted.msg.cancel.keep')}
                      confirmLabel={t('hosted.msg.cancel.action')}
                      busy={cancel.isPending}
                      onCancel={() => setAsking(null)}
                      onConfirm={() => {
                        setFailed(false);
                        cancel.mutate(send.id, {
                          onSuccess: () => {
                            setAsking(null);
                            trackAccountantMessage('acct_msg_scheduled_cancelled');
                          },
                          onError: () => (setAsking(null), setFailed(true)),
                        });
                      }}
                    />
                  </li>
                ) : (
                  <SendRow key={send.id} send={send}>
                    <Button type="button" size="sm" variant="ghost" onClick={() => setAsking(send.id)}>
                      {t('hosted.msg.cancel.action')}
                    </Button>
                  </SendRow>
                ),
              )}
          </ul>
        </>
      )}
    </QueryView>
  );
}

/** Sent: newest first; a row opens that send's detail. */
export function SentList({ onOpen }: { onOpen: (id: string) => void }) {
  const { t } = useLanguage();
  const sends = useMessageSends('sent');
  return (
    <QueryView queries={[sends]} data={sends.data} loading={<Skeleton rows={3} />} isEmpty={(d) => d.items.length === 0} empty={<ListEmpty text={t('hosted.msg.sent.empty')} />}>
      {(data) => (
        <ul className="hp-msg-list">
          {data.items.map((send) => (
            <SendRow key={send.id} send={send} onOpen={() => onOpen(send.id)} />
          ))}
        </ul>
      )}
    </QueryView>
  );
}

function ListEmpty({ text }: { text: string }) {
  return (
    <div className="hp-msg-empty">
      <Scene name="client-books-empty" size={96} />
      <p>{text}</p>
    </div>
  );
}

/** One send: each client, a status pill per channel, a skipped reason in words, Retry on a failed row. Polls while any row is pending. */
export function SendDetail({ id, onClose }: { id: string; onClose: () => void }) {
  const { t, language } = useLanguage();
  const detail = useMessageSend(id);
  const retry = useRetryMessage(id);
  const [failed, setFailed] = useState(false);
  return (
    <Drawer title={detail.data ? whenOf(detail.data.scheduledFor, language) : t('hosted.msg.tabs.sent')} onClose={onClose} closeLabel={t('common.close')}>
      {failed && (
        <div className="hp-banner hp-banner-error" role="alert">
          <span>{t('hosted.msg.detail.retryFailed')}</span>
        </div>
      )}
      <QueryView queries={[detail]} data={detail.data} loading={<Skeleton rows={3} />}>
        {(data) => (
          <ul className="hp-msg-list" data-testid="send-detail">
            {data.rows.map((row) => (
              <li key={row.messageId} className="hp-msg-row" data-testid="detail-row">
                <span className="hp-msg-row-main">
                  <span className="hp-msg-row-name" dir="auto">
                    {row.name}
                  </span>
                  <span className="hp-msg-pills">
                    {row.deliveries.map((delivery) => (
                      <span key={delivery.channel} className="hp-chip hp-msg-pill" data-status={delivery.status} data-testid={`pill-${delivery.channel}`}>
                        {t(`hosted.msg.channel.${delivery.channel}`)} · {t(`hosted.msg.status.${delivery.status}`)}
                        {delivery.status === 'SKIPPED' && delivery.reason ? ` · ${t(`hosted.msg.reason.${delivery.reason}`)}` : ''}
                        {delivery.status === 'PENDING' && delivery.notBefore ? ` · ${jerusalemClock(delivery.notBefore)}` : ''}
                      </span>
                    ))}
                    {row.read && <span className="hp-muted">{t('hosted.msg.detail.read')}</span>}
                  </span>
                </span>
                {row.retryable && (
                  <Button
                    type="button"
                    size="sm"
                    variant="secondary"
                    isLoading={retry.isPending && retry.variables === row.messageId}
                    onClick={() => {
                      setFailed(false);
                      retry.mutate(row.messageId, { onError: (error) => setFailed(!(error instanceof ApiError) || error.status !== 409) });
                    }}
                  >
                    {t('hosted.msg.detail.retry')}
                  </Button>
                )}
              </li>
            ))}
          </ul>
        )}
      </QueryView>
    </Drawer>
  );
}
