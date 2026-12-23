import { useState } from 'react';
import { Button } from '../../components/ui/Button';
import { useLanguage } from '../../lib/i18n/core';
import type { JobView } from '../data/documentsZipJob';

/**
 * MUT-1173 (alternative A, F4): where a Documents zip prepared in the background stands, in the download row itself.
 * Preparing: the status line with an indeterminate bar until the first batch, then `{done} of {total}` (issued
 * documents) with a determinate bar that never moves backward (the job's hook keeps the maximum). Ready: the word, what
 * the zip holds when known, and Download. Failed: one line and Try again. The bar is the statement-making one
 * (`.hp-statement-making*`, MUT-665): no toast, no sound; reduced motion hides the moving stripe. A row that loads
 * already Ready paints Ready with no motion; only a Preparing that turns Ready animates.
 */
export function DocumentsJobStatus({ view, estimate, onDownload, onRetry, busy }: { view: JobView; estimate?: string | null; onDownload: () => void; onRetry: () => void; busy?: boolean }) {
  const { t } = useLanguage();
  // Ready animates only when it turns up from Preparing in this row; one that loads Ready paints with no motion.
  const [previous, setPrevious] = useState(view.phase);
  const [turnedReady, setTurnedReady] = useState(false);
  if (previous !== view.phase) {
    setPrevious(view.phase);
    setTurnedReady(previous === 'preparing' && view.phase === 'ready');
  }

  if (view.phase === 'idle') return null;
  if (view.phase === 'preparing') {
    const determinate = view.done !== null && view.total !== null;
    return (
      <div className="hp-statement-making hp-documents-job" role="status" data-testid="documents-job-preparing">
        <span className="hp-statement-making-line">
          <span>
            {t('hosted.receipts.library.zip.preparing')}
            {determinate && (
              <>
                {' '}
                <span className="hp-documents-job-count">{t('hosted.sharing.download.progress', { done: String(view.done), total: String(view.total) })}</span>
              </>
            )}
          </span>
          {determinate ? (
            <span className="hp-statement-making-bar hp-statement-making-bar--fill" role="progressbar" aria-valuemin={0} aria-valuemax={view.total ?? 0} aria-valuenow={view.done ?? 0} aria-label={t('hosted.receipts.library.zip.preparing')}>
              <i style={{ inlineSize: `${Math.min(100, Math.round(((view.done ?? 0) / (view.total ?? 1)) * 100))}%` }} />
            </span>
          ) : (
            <span className="hp-statement-making-bar hp-documents-job-indeterminate" aria-hidden="true">
              <i />
            </span>
          )}
        </span>
        {view.offline && <span className="hp-statement-making-slow">{t('hosted.sharing.download.offline')}</span>}
      </div>
    );
  }
  if (view.phase === 'failed') {
    return (
      <div className="hp-statement-making hp-documents-job" role="alert" data-testid="documents-job-failed">
        <span className="hp-statement-making-line">
          <span>{t('hosted.receipts.library.zip.failed')}</span>
          <Button type="button" variant="secondary" size="sm" onClick={onRetry} isLoading={busy === true} keepLabelWhileLoading>
            {t('hosted.receipts.library.zip.retry')}
          </Button>
        </span>
      </div>
    );
  }
  return (
    <div className={`hp-statement-making hp-documents-job${turnedReady ? ' hp-documents-job-turned' : ''}`} role="status" data-testid="documents-job-ready">
      <span className="hp-statement-making-line">
        <span>
          {t('hosted.sharing.download.ready')}
          {estimate ? ` · ${estimate}` : ''}
        </span>
        <Button type="button" size="sm" onClick={onDownload} isLoading={busy === true} keepLabelWhileLoading>
          {t('hosted.sharing.download.download')}
        </Button>
      </span>
    </div>
  );
}
