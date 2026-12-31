import type { ReactNode } from 'react';
import { Button } from '../../components/ui/Button';
import { ChevronIcon } from '../../components/icons/generated/ChevronIcon';
import './allocation/allocation.css';
import { useLanguage } from '../../lib/i18n/core';
import type { IssuedZipPhase } from '../data/issuedZip';

/**
 * MUT-1595: the floating bar of the documents list while documents are picked: "{n} selected", Select all {n} (every
 * match, once the loaded rows are all picked), Clear, Download and, only where sending exists, Send {n}. The filled
 * button follows the filter: Send in Unpaid or Not sent, Download otherwise. Over 200 Download is off and the bar says
 * so before anything is asked. Same bar classes as the receipts bar.
 */
export interface IssuedSelectionBarProps {
  open: boolean;
  count: number;
  allMatching: boolean;
  selectAllCount: number | null;
  /** Past the 200-file cap, known before any request. */
  overCount: boolean;
  canSend: boolean;
  /** The filter makes Send the likely next step. */
  sendFirst: boolean;
  offline: boolean;
  phase: IssuedZipPhase;
  onClear: () => void;
  onSelectAll: () => void;
  onDownload: () => void;
  onSend: () => void;
  /** MUT-2800: Download opens a choice (a chevron says so), drawn above it while `choice` is set. */
  asks?: boolean;
  choice?: ReactNode;
}

export function IssuedSelectionBar({ open, count, allMatching, selectAllCount, overCount, canSend, sendFirst, offline, phase, onClear, onSelectAll, onDownload, onSend, asks = false, choice }: IssuedSelectionBarProps) {
  const { t } = useLanguage();
  const busy = phase === 'busy';
  const refused = overCount || phase === 'count';
  const downloadFilled = !canSend || !sendFirst;
  return (
    <div className="hp-selbar-wrap" data-open={open} aria-hidden={!open || undefined} inert={!open || undefined}>
      <div className="hp-selbar hp-glass" role="region" aria-label={t('hosted.issue.list.sel.bar')} data-testid="issued-selbar">
        <span className="hp-selbar-count" role="status" aria-live="polite">
          {allMatching ? t('hosted.issue.list.sel.allDone', { n: String(count) }) : t('hosted.issue.list.sel.count', { n: String(count) })}
        </span>
        <span className="hp-selbar-actions">
          {selectAllCount !== null && !allMatching && (
            <button type="button" className="hp-link-button press" onClick={onSelectAll} data-testid="issued-select-all">
              {t('hosted.issue.list.sel.selectAll', { n: String(selectAllCount) })}
            </button>
          )}
          <button type="button" className="hp-link-button press" onClick={onClear} data-testid="issued-clear-selection">
            {t('hosted.issue.list.sel.clear')}
          </button>
          <span className="hp-menu-anchor">
            <Button variant={downloadFilled ? 'primary' : 'secondary'} size="sm" onClick={onDownload} disabled={offline || busy || refused || count === 0} data-testid="issued-download" {...(asks ? { 'aria-haspopup': 'menu' as const, 'aria-expanded': !!choice } : {})}>
              {busy ? t('hosted.issue.list.preparing') : t('hosted.issue.list.download')}
              {asks && !busy && <ChevronIcon className="hp-chevron-down" />}
            </Button>
            {choice}
          </span>
          {canSend && (
            <Button variant={downloadFilled ? 'secondary' : 'primary'} size="sm" onClick={onSend} disabled={offline || count === 0} data-testid="issued-send">
              {t('hosted.issue.list.send', { n: String(count) })}
            </Button>
          )}
        </span>
        {refused && (
          <span className="hp-selbar-note hp-selbar-note-notice" role="status">
            {t('hosted.issue.list.zipCap')}
          </span>
        )}
        {phase === 'failed' && (
          <span className="hp-selbar-note hp-selbar-note-failed" role="alert">
            {t('hosted.issue.list.zipFailed')}{' '}
            <button type="button" className="hp-link-button press" onClick={onDownload}>
              {t('hosted.issue.list.retry')}
            </button>
          </span>
        )}
      </div>
    </div>
  );
}
