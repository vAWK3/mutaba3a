import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import { useTp } from '../../lib/i18n/plural';
import type { ZipPhase } from '../data/receiptZip';

/**
 * MUT-1333: the floating bar of the Receipts page while receipts are picked, at every width: "N selected", Select all N
 * (every match, once the loaded rows are all picked), Clear and Download zip. It rises from the bottom and returns there
 * (it stays mounted, hidden, so it can go back down). Over 200: Download is off and the bar says so before anything is
 * asked; over 500 MB (after the mint): it says so and stays off until the selection changes; a failure says so with Try
 * again. No toast after a download: the browser's own downloader is the confirmation.
 */
export interface ReceiptSelectionBarProps {
  open: boolean;
  /** Nothing is picked: only a refusal or failure is shown (the stream sent the page back). */
  noteOnly?: boolean;
  /** What would be downloaded: the picked ids, or every match. */
  count: number;
  allMatching: boolean;
  /** Offered when every loaded row is picked and more match than are loaded. */
  selectAllCount: number | null;
  /** Past the 200-file cap, known before any request. */
  overCount: boolean;
  phase: ZipPhase;
  canRetry: boolean;
  onClear: () => void;
  onSelectAll: () => void;
  onDownload: () => void;
  /** MUT-430: Delete on the To review tab (explicit picks only: off while every match is selected). Absent = not offered. */
  onDelete?: () => void;
  onRetry: () => void;
}

export function ReceiptSelectionBar({ open, noteOnly = false, count, allMatching, selectAllCount, overCount, phase, canRetry, onClear, onSelectAll, onDownload, onDelete, onRetry }: ReceiptSelectionBarProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const busy = phase === 'busy';
  const refused = phase === 'size' ? t('hosted.receipts.library.zip.overSize') : overCount || phase === 'count' ? t('hosted.receipts.library.zip.overCount') : null;
  return (
    <div className="hp-selbar-wrap" data-open={open} aria-hidden={!open || undefined} inert={!open || undefined}>
      <div className="hp-selbar hp-glass" role="region" aria-label={t('hosted.receipts.library.barLabel')}>
        {!noteOnly && (
          <span className="hp-selbar-count" role="status" aria-live="polite">
            {allMatching ? t('hosted.receipts.library.allSelected', { count }) : tp('hosted.receipts.library.selected', count)}
          </span>
        )}
        {!noteOnly && (
          <span className="hp-selbar-actions">
            {selectAllCount !== null && !allMatching && (
              <button type="button" className="hp-link-button press" onClick={onSelectAll}>
                {t('hosted.receipts.library.selectAllMatching', { count: selectAllCount })}
              </button>
            )}
            <button type="button" className="hp-link-button press" onClick={onClear}>
              {t('hosted.receipts.library.clearSelection')}
            </button>
            {onDelete && (
              <>
                {allMatching && (
                  <span id="hp-selbar-pick-to-delete" className="hp-selbar-note-notice">
                    {t('hosted.receipts.library.pickToDelete')}
                  </span>
                )}
                <Button variant="danger" size="sm" onClick={onDelete} disabled={allMatching || count === 0} {...(allMatching ? { 'aria-describedby': 'hp-selbar-pick-to-delete' } : {})}>
                  {t('common.delete')}
                </Button>
              </>
            )}
            <Button variant="primary" size="sm" onClick={onDownload} disabled={busy || refused !== null || count === 0}>
              {t(busy ? 'hosted.receipts.library.zip.preparing' : 'hosted.receipts.library.zip.download')}
            </Button>
          </span>
        )}
        {refused && (
          <span className="hp-selbar-note hp-selbar-note-notice" role="status">
            {refused}
          </span>
        )}
        {phase === 'failed' && (
          <span className="hp-selbar-note hp-selbar-note-failed" role="alert">
            {t('hosted.receipts.library.zip.failed')}
            {canRetry && (
              <>
                {' '}
                <button type="button" className="hp-link-button press" onClick={onRetry}>
                  {t('hosted.receipts.library.zip.retry')}
                </button>
              </>
            )}
          </span>
        )}
      </div>
    </div>
  );
}
