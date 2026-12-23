/* eslint-disable react-refresh/only-export-components */
import { useState } from 'react';
import { ReceiptIcon } from '../../components/icons/generated';
import { getLocale, useLanguage } from '../../lib/i18n/core';
import { CLOCK_24H } from '../format/dates';
import { reasonKey, type SubjectFacts } from '../inquiries/inquiryRules';
import { DESK_ZONE } from '../support/when';
import type { ConversationMessage, ThreadRef } from './conversationsApi';
import { MessageFile } from './ThreadFileView';

/** One message of a conversation or of a question on a record (MUT-1712, MUT-1564): the same bubble in both. */

/** Quiet-hours waits of this opening: message id → when push and email go. */
const quietByMessage = new Map<string, string>();
export const noteQuiet = (messageId: string, until: string | null): void => void (until && quietByMessage.set(messageId, until));

export function clockOf(iso: string, language: Parameters<typeof getLocale>[0]): string {
  return new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', timeZone: DESK_ZONE, ...CLOCK_24H }).format(new Date(iso));
}

export function ThreadBubble({ message, fresh, thread, facts }: { message: ConversationMessage; fresh: boolean; thread: ThreadRef | null; /** A question's record: what its chips say. */ facts?: SubjectFacts }) {
  const { t, language } = useLanguage();
  const quiet = quietByMessage.get(message.id);
  const [now] = useState(() => Date.now());
  const waiting = message.mine && quiet && new Date(quiet).getTime() > now;
  const classes = ['hp-support-bubble', message.mine ? 'hp-support-bubble--you' : 'hp-support-bubble--team', fresh ? 'hp-support-bubble--new' : null].filter(Boolean).join(' ');
  return (
    <>
      <div className={classes} data-testid="conversation-bubble">
        <span className={message.mine ? 'hp-support-bubble-by sr-only' : 'hp-support-bubble-by'}>{message.mine ? t('hosted.support.thread.you') : (message.authorName ?? t('hosted.msg.client.title'))}</span>
        {facts && message.reasons?.map((reason) => <strong key={reason}>{t(reasonKey(reason, facts))}</strong>)}
        {facts && message.answerCode && <strong>{t(facts.expense ? 'hosted.inquiry.noReceipt' : 'hosted.inquiry.noDocument')}</strong>}
        {message.body !== '' && <span dir="auto">{message.body}</span>}
        {message.file && thread && <MessageFile thread={thread} file={message.file} />}
        {message.filedAsReceipt && (
          <span className="hp-inquiry-filed" data-testid="inquiry-filed">
            <ReceiptIcon size={16} aria-hidden="true" /> {t('hosted.inquiry.filed')}
          </span>
        )}
        {message.broadcast && <span className="hp-support-bubble-by" data-testid="conversation-broadcast">{t('hosted.conv.broadcast')}</span>}
      </div>
      {waiting && quiet && (
        <p className="hp-support-replyby" data-testid="conversation-quiet">
          {t('hosted.conv.quiet', { time: clockOf(quiet, language) })}
        </p>
      )}
    </>
  );
}
