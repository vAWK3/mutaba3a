import { Link } from '@tanstack/react-router';
import { Button } from '../../../components/ui/Button';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { useT } from '../../../lib/i18n/core';
import { Empty, QueryView, Skeleton } from '../../components/QueryView';
import { SUPPORT_QUEUE_FILTERS, useSupportQueue, type SupportQueueFilter, type SupportQueueRow, type SupportQueueStatus } from '../../data/operatorSupportQueries';
import { closedText, useSupportClockText } from '../../operator/useSupportClockText';
import { OperatorSupportSettings } from './OperatorSupportSettings';
import { OperatorSupportThread } from './OperatorSupportThread';

const SKELETON_ROWS = 4;

export interface OperatorSupportPageProps {
  filter: SupportQueueFilter;
  status: SupportQueueStatus;
  threadId: string | null;
  settingsOpen: boolean;
  onFilter: (filter: SupportQueueFilter) => void;
  onStatus: (status: SupportQueueStatus) => void;
  onSettings: (open: boolean) => void;
  onCloseThread: () => void;
}

/**
 * MUT-1385 (S1d, epic MUT-1238; ux.md §3.5, console C with A's context column): Operator › Messages. The queue in
 * reply-by order (the server's sort), each row's clock state in words beside its colour; Mine / Unassigned / P1 and
 * Closed narrow it. A thread opens as a drawer over the queue (`/operator/support/<id>`, the alert mail's link too);
 * Desk settings holds the hours, the name on replies, the cost and the saved replies.
 */
export function OperatorSupportPage({ filter, status, threadId, settingsOpen, onFilter, onStatus, onSettings, onCloseThread }: OperatorSupportPageProps) {
  const t = useT();
  const query = useSupportQueue(filter, status);
  return (
    <div className="hp-operator-support">
      <div className="hp-operator-filters hp-operator-support-bar">
        <SegmentedControl
          className="hp-operator-filter"
          ariaLabel={t('hosted.operator.support.filterLabel')}
          value={filter}
          onChange={onFilter}
          options={SUPPORT_QUEUE_FILTERS.map((value) => ({ value, label: t(`hosted.operator.support.filter.${value}`) }))}
        />
        <Button type="button" variant="secondary" size="sm" aria-pressed={status === 'closed'} onClick={() => onStatus(status === 'closed' ? 'active' : 'closed')}>
          {t('hosted.operator.support.closedFilter')}
        </Button>
        <Button type="button" variant="ghost" size="sm" onClick={() => onSettings(true)}>
          {t('hosted.operator.support.settings.title')}
        </Button>
      </div>
      <QueryView
        queries={[query]}
        data={query.data?.threads}
        isEmpty={(threads) => threads.length === 0}
        loading={<Skeleton rows={SKELETON_ROWS} />}
        empty={<Empty title={t('hosted.operator.support.empty')} />}
      >
        {(threads) => (
          <ul className="hp-passkey-list hp-operator-list" aria-label={t('hosted.operator.support.listLabel')}>
            {threads.map((row) => (
              <QueueRow key={row.id} row={row} current={row.id === threadId} />
            ))}
          </ul>
        )}
      </QueryView>
      {threadId && <OperatorSupportThread key={threadId} id={threadId} onClose={onCloseThread} />}
      {settingsOpen && <OperatorSupportSettings onClose={() => onSettings(false)} />}
    </div>
  );
}

function QueueRow({ row, current }: { row: SupportQueueRow; current: boolean }) {
  const t = useT();
  const clock = useSupportClockText();
  const who = row.requester.name ?? row.requester.email ?? '';
  const state = row.status === 'closed' ? closedText(t, row.outcome) : clock.state(row);
  return (
    <li className="hp-passkey-row hp-operator-support-row" data-due={row.dueState ?? row.status} aria-current={current || undefined}>
      <span className="hp-passkey-text">
        <Link className="hp-operator-account-link press" to="/operator/support/$threadId" params={{ threadId: row.id }} search={true}>
          <span className="hp-passkey-name">{t(`hosted.support.cat.${row.category}`)}</span>
        </Link>
        <span className="hp-option-sub">
          <span className="hp-operator-support-priority" data-priority={row.priority}>
            {row.priority}
          </span>{' '}
          {row.unverifiedSender && (
            <>
              <span className="hp-operator-support-flag">{t('hosted.operator.support.unverified')}</span>{' '}
            </>
          )}
          · <bdi>{who}</bdi> · {row.ownerName ? <bdi>{row.ownerName}</bdi> : t('hosted.operator.support.unassigned')}
        </span>
        <span className="hp-option-sub">
          {t('hosted.operator.support.replyBy', { when: clock.replyBy(row.replyBy) })}
          {state && (
            <>
              {' · '}
              <span className="hp-operator-support-due">{state}</span>
            </>
          )}
        </span>
      </span>
    </li>
  );
}
