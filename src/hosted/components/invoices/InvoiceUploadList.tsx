import { Badge } from '../../../components/ui/Badge';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import type { IncomeInvoice } from '../../api/client';
import type { UploadRow } from '../../data/useInvoiceFiles';

/**
 * MUT-509 (AC2): one row per file under the drop strip: Waiting, Uploading %, Checking…, Reading…, Read, or Failed with
 * the reason and, where it helps, Try again. Once the inbox answered, the row follows the item in the list (checked,
 * read, or not read). When every file is Read or Failed the list folds into one line, «N invoices added», with the
 * failures kept under it.
 */

type UploadShown = 'waiting' | 'uploading' | 'checking' | 'reading' | 'read' | 'unread' | 'failed' | 'held';

/** What the row shows: the upload's own state until the item is in the list, then the item's. */
function shownOf(row: UploadRow, item: IncomeInvoice | undefined): UploadShown {
  if (row.state !== 'checking' && row.state !== 'reading') return row.state;
  if (!item) return row.state;
  if (item.scanStatus === 'PENDING') return 'checking';
  if (item.reading === 'done') return 'read';
  if (item.reading === 'failed') return 'unread';
  return 'reading';
}

const FINISHED: ReadonlySet<UploadShown> = new Set(['read', 'unread', 'failed']);

export function InvoiceUploadList({ rows, items, onRetry }: { rows: UploadRow[]; items: IncomeInvoice[]; onRetry: (key: string) => void }) {
  const { t } = useLanguage();
  const tp = useTp();
  if (rows.length === 0) return null;
  const byId = new Map(items.map((item) => [item.id, item]));
  const shown = rows.map((row) => ({ row, state: shownOf(row, row.id ? byId.get(row.id) : undefined) }));
  const folded = shown.every((s) => FINISHED.has(s.state));
  const visible = folded ? shown.filter((s) => s.state === 'failed') : shown;
  const added = shown.filter((s) => s.state === 'read' || s.state === 'unread').length;

  const words = (row: UploadRow, state: UploadShown): string => {
    switch (state) {
      case 'uploading':
        return t('hosted.invoices.upload.uploading', { percent: row.percent });
      case 'unread':
        return t('hosted.invoices.state.failed');
      case 'failed':
      case 'held':
        return row.error ?? t('hosted.invoices.upload.failed');
      default:
        return t(`hosted.invoices.upload.${state}`);
    }
  };

  return (
    <ul className="hp-invoice-uploads" role="status" aria-label={t('hosted.invoices.upload.list')}>
      {folded && added > 0 && <li className="hp-invoice-upload-done">{tp('hosted.invoices.upload.added', added)}</li>}
      {visible.map(({ row, state }) => (
        <li key={row.key} className={`hp-invoice-upload${state === 'failed' || state === 'unread' ? ' hp-invoice-upload-failed' : ''}`} data-testid="invoice-upload">
          <span className="hp-invoice-upload-name">{row.name}</span>
          <span className="hp-invoice-upload-state">
            {row.duplicate && (
              <Badge variant="warning" size="sm">
                {t('hosted.invoices.upload.duplicate')}
              </Badge>
            )}
            <span>{words(row, state)}</span>
            {state === 'failed' && row.retry && (
              <Button variant="ghost" size="sm" onClick={() => onRetry(row.key)}>
                {t('hosted.invoices.upload.retry')}
              </Button>
            )}
          </span>
          {state === 'uploading' && (
            <div className="hp-progress" role="progressbar" aria-label={row.name} aria-valuemin={0} aria-valuemax={100} aria-valuenow={row.percent}>
              <span style={{ inlineSize: `${row.percent}%` }} />
            </div>
          )}
        </li>
      ))}
    </ul>
  );
}
