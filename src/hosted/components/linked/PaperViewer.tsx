import { useQuery } from '@tanstack/react-query';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { api } from '../../api/client';
import { formatDay } from '../../format/dates';
import { useReceipt } from '../../data/receiptQueries';
import { ReceiptPreview } from '../ReceiptPreview';
import type { LinkedRowModel } from '../../data/linkedPapers';
import type { Target } from '../../data/linkedPapersQueries';
import { PaperTitle } from './PaperTitle';

/**
 * MUT-2178 (ux-refined §2.4): a paper opened from its row. Bills and expenses hold it as a receipt (the usual preview);
 * an issued document's paper is an attachment, served as a download. Unlink has no confirm: the caller offers Undo.
 */
export function PaperViewer({ profileId, target, row, canUnlink, onBack, onUnlink }: { profileId: string; target: Target; row: LinkedRowModel; canUnlink: boolean; onBack: () => void; onUnlink: () => void }) {
  const { t, language } = useLanguage();
  const receipt = useReceipt(profileId, target.type === 'issued' ? '' : (row.fileId ?? ''));
  const download = useQuery({
    queryKey: ['linked-paper-download', profileId, row.fileId],
    queryFn: () => api.attachmentDownload(profileId, row.fileId as string),
    enabled: target.type === 'issued' && !!row.fileId,
    staleTime: 60_000,
    retry: false,
  });
  return (
    <section className="hp-link-pane hp-paper-viewer" aria-label={t('hosted.linkedDocs.add')} data-testid="paper-viewer">
      <header className="hp-link-pane-head">
        <Button type="button" variant="ghost" size="sm" onClick={onBack}>
          {t('common.back')}
        </Button>
        <h3>
          <PaperTitle kind={row.kind} number={row.number} />
        </h3>
      </header>
      {target.type !== 'issued' && receipt.data && <ReceiptPreview profileId={profileId} receipt={receipt.data} />}
      <dl className="hp-bill-facts">
        {row.date && (
          <div>
            <dt>{t('hosted.linkedDocs.date')}</dt>
            <dd>{formatDay(row.date, language)}</dd>
          </div>
        )}
        {row.fileType && (
          <div>
            <dt>{t('hosted.linkedDocs.fileType.label')}</dt>
            <dd>{t(row.fileType === 'PDF' ? 'hosted.linkedDocs.fileType.pdf' : 'hosted.linkedDocs.fileType.photo')}</dd>
          </div>
        )}
      </dl>
      <div className="hp-link-pane-foot">
        {canUnlink && (
          <Button type="button" variant="ghost" onClick={onUnlink}>
            {t('hosted.linkedDocs.unlink')}
          </Button>
        )}
        {target.type === 'issued' && download.data && (
          <a className="hp-link-button press" href={download.data.url} download>
            {t('hosted.receipts.preview.download')}
          </a>
        )}
      </div>
    </section>
  );
}
