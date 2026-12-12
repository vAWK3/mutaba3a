import { Button } from '../../components/ui/Button';
import { getLocale, useLanguage } from '../../lib/i18n/core';
import { BULK_SEND_MAX, reasonCounts, retryable, type BulkPlan, type BulkResult } from '../data/issuedBulkSend';
import { formatDay } from '../format/dates';
import { Drawer } from './Drawer';
import { Skeleton } from './QueryView';

/**
 * MUT-1595 (epic MUT-1585, Basel's send rules): the confirmation before a bulk send, and its progress and result. The
 * confirm says only what the person needs to decide: how many are skipped and why, what was sent before (named, with its
 * address and date, when it is one; counted, then listed up to five, when several), the 50-a-send cap and the hourly room.
 * Buttons: "Send X, skip Y" (just "Send X" when nothing is skipped) and Cancel; when every document is skipped, "Show them".
 */
export type BulkPhase = { kind: 'planning' } | { kind: 'confirm'; plan: BulkPlan } | { kind: 'sending'; plan: BulkPlan } | { kind: 'result'; plan: BulkPlan; result: BulkResult } | { kind: 'error' };

export interface BulkSendDrawerProps {
  phase: BulkPhase;
  /** How many were selected in all (the cap line counts what stays selected). */
  selected: number;
  /** A document's title ("Tax invoice 1047") from what is loaded, else the type and number. */
  titleOf: (id: string, docType: string, number: number) => string;
  onConfirm: () => void;
  onCancel: () => void;
  onShowSkipped: (ids: string[]) => void;
  onRetry: (ids: string[]) => void;
}

const SHOWN_LINES = 5;

export function BulkSendDrawer({ phase, selected, titleOf, onConfirm, onCancel, onShowSkipped, onRetry }: BulkSendDrawerProps) {
  const { t, language } = useLanguage();
  const reasonsText = (skipped: ReadonlyArray<{ reason: Parameters<typeof reasonCounts>[0][number]['reason'] }>) => reasonCounts(skipped).map((r) => t(`hosted.issue.list.bulk.reason.${r.reason}`, { n: String(r.n) })).join(', ');
  const timeOf = (iso: string) => new Intl.DateTimeFormat(getLocale(language), { hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).format(new Date(iso));

  if (phase.kind === 'planning' || phase.kind === 'sending') {
    return (
      <Drawer title={t('hosted.issue.list.bulk.title', { n: String(selected) })} onClose={onCancel} closeLabel={t('hosted.issue.list.panel.close')}>
        <div aria-busy="true" data-testid="bulk-busy">
          <Skeleton />
        </div>
      </Drawer>
    );
  }
  if (phase.kind === 'error') {
    return (
      <Drawer title={t('hosted.issue.list.bulk.title', { n: String(selected) })} onClose={onCancel} closeLabel={t('hosted.issue.list.panel.close')} footer={<Button variant="secondary" onClick={onCancel}>{t('hosted.issue.list.bulk.cancel')}</Button>}>
        <p role="alert" data-testid="bulk-error">
          {t('hosted.issue.list.bulk.error')}
        </p>
      </Drawer>
    );
  }
  if (phase.kind === 'result') {
    const { result } = phase;
    const skipped = result.skipped.filter((s) => s.reason !== 'RATE_LIMITED' && s.reason !== 'FAILED');
    const again = retryable(result.skipped);
    return (
      <Drawer
        title={t('hosted.issue.list.bulk.title', { n: String(selected) })}
        onClose={onCancel}
        closeLabel={t('hosted.issue.list.panel.close')}
        footer={<Button variant="primary" onClick={onCancel} data-testid="bulk-done">{t('hosted.issue.list.bulk.done')}</Button>}
      >
        <div data-testid="bulk-result">
          <p role="status">{t('hosted.issue.list.bulk.sent', { n: String(result.sent.length) })}</p>
          {skipped.length > 0 && (
            <p>
              {t('hosted.issue.list.bulk.skipped', { n: String(skipped.length) })}{' '}
              <button type="button" className="hp-link-button press" onClick={() => onShowSkipped(skipped.map((s) => s.id))} data-testid="bulk-show-skipped">
                {t('hosted.issue.list.bulk.show')}
              </button>
            </p>
          )}
          {again.length > 0 && (
            <p>
              {t('hosted.issue.list.bulk.failed', { n: String(again.length) })}
              {result.retryAt ? ` · ${t('hosted.issue.list.bulk.rate', { n: String(result.sent.length), time: timeOf(result.retryAt) })}` : ''}{' '}
              <button type="button" className="hp-link-button press" onClick={() => onRetry(again)} data-testid="bulk-retry">
                {t('hosted.issue.list.bulk.tryAgain')}
              </button>
            </p>
          )}
        </div>
      </Drawer>
    );
  }
  const { plan } = phase;
  const skippedCount = plan.skipped.length;
  const toSend = plan.toSend;
  const shown = plan.alreadySent.slice(0, SHOWN_LINES);
  const stays = Math.max(0, selected - BULK_SEND_MAX);
  const label = skippedCount > 0 ? t('hosted.issue.list.bulk.confirmSkip', { x: String(toSend), y: String(skippedCount) }) : t('hosted.issue.list.bulk.confirm', { x: String(toSend) });
  const sentLine = (s: BulkPlan['alreadySent'][number]) => ({ document: titleOf(s.id, s.docType, s.number), address: s.to, date: formatDay(s.at.slice(0, 10), language) });
  return (
    <Drawer
      title={t('hosted.issue.list.bulk.title', { n: String(selected) })}
      onClose={onCancel}
      closeLabel={t('hosted.issue.list.panel.close')}
      footer={
        <>
          <Button variant="secondary" onClick={onCancel} data-testid="bulk-cancel">
            {t('hosted.issue.list.bulk.cancel')}
          </Button>
          {toSend > 0 ? (
            <Button variant="primary" onClick={onConfirm} data-testid="bulk-confirm">
              {label}
            </Button>
          ) : (
            <Button variant="primary" onClick={() => onShowSkipped(plan.skipped.map((s) => s.id))} data-testid="bulk-show-all-skipped">
              {t('hosted.issue.list.bulk.show')}
            </Button>
          )}
        </>
      }
    >
      <div data-testid="bulk-confirm-body">
        {skippedCount > 0 && <p data-testid="bulk-skip-line">{t('hosted.issue.list.bulk.skipLine', { y: String(skippedCount), reasons: reasonsText(plan.skipped) })}</p>}
        {plan.alreadySent.length === 1 && <p data-testid="bulk-sent-one">{t('hosted.issue.list.bulk.sentOne', sentLine(plan.alreadySent[0]!))}</p>}
        {plan.alreadySent.length > 1 && (
          <>
            <p data-testid="bulk-sent-many">{t('hosted.issue.list.bulk.sentMany', { n: String(plan.alreadySent.length) })}</p>
            <ul>
              {shown.map((s) => (
                <li key={s.id}>{t('hosted.issue.list.bulk.sentLine', sentLine(s))}</li>
              ))}
            </ul>
            {plan.alreadySent.length > SHOWN_LINES && <p className="hp-muted">{t('hosted.issue.list.bulk.more', { m: String(plan.alreadySent.length - SHOWN_LINES) })}</p>}
          </>
        )}
        {(plan.capped || stays > 0) && <p data-testid="bulk-cap">{t('hosted.issue.list.bulk.cap', { n: String(Math.max(stays, 1)) })}</p>}
        {plan.rateLimited && <p data-testid="bulk-rate">{t('hosted.issue.list.bulk.rate', { n: String(plan.rateLimited.now), time: timeOf(plan.rateLimited.retryAt) })}</p>}
      </div>
    </Drawer>
  );
}
