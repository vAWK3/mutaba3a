import { Button } from '../../components/ui/Button';
import { ErrorIcon, HelpArIcon, HelpIcon, MessagesIcon } from '../../components/icons/generated';
import { useLanguage, useT } from '../../lib/i18n/core';
import { Skeleton } from '../components/QueryView';
import { RowIcon } from '../components/RowIcon';
import { RowButton, RowGroup } from '../components/YouRows';
import type { SupportThreadRow } from './supportApi';
import { useSupportThreads } from './useSupport';
import { useSupportDrawers } from './useSupportDrawers';
import { useWhenText } from './useWhenText';
import './support.css';

/**
 * MUT-1384 (AC2, AC11): You › Help's top, where the desk is on: Ask for help (D1, `help-ar` in Arabic, never mirrored),
 * then Your questions once there is one. No empty-state sentence: with no question there is no list.
 */
export function AskForHelpRow() {
  const t = useT();
  const { language } = useLanguage();
  const drawers = useSupportDrawers();
  const Icon = language === 'ar' ? HelpArIcon : HelpIcon;
  return (
    <RowGroup>
      <RowButton
        lead={
          <span className="hp-you-row-icon" aria-hidden="true" data-icon={language === 'ar' ? 'help-ar' : 'help'}>
            <Icon size={20} />
          </span>
        }
        label={t('hosted.support.ask.title')}
        onClick={() => drawers.openAsk({ door: 'help' })}
      />
    </RowGroup>
  );
}

const SKELETON_ROWS = 3;

export function YourQuestions() {
  const t = useT();
  const query = useSupportThreads(true);
  const drawers = useSupportDrawers();
  if (query.isPending) return <Skeleton rows={SKELETON_ROWS} />;
  if (query.isError && !query.data) {
    return (
      <div className="hp-banner hp-banner-error" role="alert">
        <ErrorIcon className="hp-banner-icon" />
        <span>{t('hosted.support.err.load')}</span>
        <Button variant="ghost" size="sm" className="hp-banner-ask" onClick={() => void query.refetch()}>
          {t('hosted.support.err.retry')}
        </Button>
      </div>
    );
  }
  const threads = query.data?.pages.flatMap((page) => page.threads) ?? [];
  if (threads.length === 0) return null;
  return (
    <RowGroup label={t('hosted.support.questions.title')}>
      {threads.map((thread) => (
        <QuestionRow key={thread.id} thread={thread} onOpen={() => drawers.openThread(thread.id)} />
      ))}
      {query.hasNextPage && <RowButton lead={<RowIcon icon={MessagesIcon} />} label={t('hosted.support.questions.more')} disabled={query.isFetchingNextPage} onClick={() => void query.fetchNextPage()} />}
    </RowGroup>
  );
}

function QuestionRow({ thread, onOpen }: { thread: SupportThreadRow; onOpen: () => void }) {
  const t = useT();
  const when = useWhenText();
  const state =
    thread.status === 'closed'
      ? t('hosted.support.state.closed')
      : thread.unread || thread.status === 'waiting_on_person'
        ? t('hosted.support.state.replied')
        : t('hosted.support.received.replyBy', { when: when.replyBy(thread.replyBy) });
  return (
    <RowButton
        lead={<RowIcon icon={MessagesIcon} />}
        label={t(`hosted.support.cat.${thread.category}`)}
        sub={
          <>
            <span className="hp-support-row-preview" dir="auto">
              {thread.preview}
            </span>
            <span className="hp-support-row-state">
              {state} · {when.listed(thread.lastMessageAt)}
            </span>
          </>
        }
        tail={
          <>
            {thread.unread && <span className="hp-support-unread-dot" role="img" aria-label={t('hosted.support.questions.unread')} />}
            <span className="hp-you-row-tail" aria-hidden="true">
              ›
            </span>
          </>
        }
        onClick={onOpen}
        className={thread.unread ? 'hp-support-row--unread' : undefined}
      />
  );
}
