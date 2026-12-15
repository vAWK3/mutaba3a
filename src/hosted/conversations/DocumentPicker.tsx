import { BackIcon, CreditNoteIcon, FileIcon, ReceiptIcon } from '../../components/icons/generated';
import { Button } from '../../components/ui/Button';
import { getLocale, useLanguage, useT } from '../../lib/i18n/core';
import { QueryView } from '../components/QueryView';
import { sizeParts, typeLabel } from './conversationFiles';
import type { FileSourceItem, FileSourceKind, ThreadRef } from './conversationsApi';
import { useFileSources } from './useConversationFiles';

/**
 * MUT-1999 (layout B): a document already in MTB3A, picked in place of a file from the computer. The thread's profile's
 * clean receipts, bills, invoices, credit notes and scans, newest first (the server lists nothing else). A pick makes a
 * READY file at once and leaves for the preview step.
 */
const ICON_OF_KIND: Record<FileSourceKind, typeof FileIcon> = { receipt: ReceiptIcon, bill: FileIcon, invoice: ReceiptIcon, credit_note: CreditNoteIcon, document: FileIcon };

export function DocumentPicker({ thread, picking, failed, onPick, onBack }: { thread: ThreadRef; picking: string | null; failed: boolean; onPick: (item: FileSourceItem) => void; onBack: () => void }) {
  const t = useT();
  const { language } = useLanguage();
  const query = useFileSources(thread);
  const items = query.data?.pages.flatMap((page) => page.items) ?? [];
  const day = new Intl.DateTimeFormat(getLocale(language), { day: 'numeric', month: 'short', year: 'numeric', timeZone: 'UTC' });
  return (
    <div className="hp-conv-step" data-testid="document-picker">
      <div className="hp-conv-step-head">
        <button type="button" className="hp-conv-more press" aria-label={t('hosted.conv.files.back')} onClick={onBack} data-testid="picker-back">
          <BackIcon size={20} />
        </button>
        <h3>{t('hosted.conv.files.documents')}</h3>
      </div>
      {failed && (
        <p className="hp-banner hp-banner-error" role="alert">
          {t('hosted.support.err.send')}
        </p>
      )}
      <QueryView queries={[query]} data={query.data}>
        {() =>
          items.length === 0 ? (
            <p className="hp-support-system" data-testid="picker-empty">
              {t('hosted.conv.files.documentsEmpty')}
            </p>
          ) : (
            <ul className="hp-conv-doc-list">
              {items.map((item) => {
                const Icon = ICON_OF_KIND[item.kind];
                const size = sizeParts(item.sizeBytes);
                return (
                  <li key={item.sourceId}>
                    <button type="button" className="hp-conv-doc press" disabled={picking !== null} aria-busy={picking === item.sourceId} onClick={() => onPick(item)} data-testid="picker-row">
                      <Icon size={20} />
                      <span className="hp-conv-doc-text">
                        <bdi className="hp-conv-doc-title">{item.title}</bdi>
                        <span className="hp-conv-doc-meta">
                          {t(`hosted.conv.files.kind.${item.kind}`)} · {day.format(new Date(`${item.date}T00:00:00Z`))} · {typeLabel(item.mimeType)} · {t(`hosted.conv.files.size.${size.unit}`, { value: size.value })}
                        </span>
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )
        }
      </QueryView>
      {query.hasNextPage && (
        <Button variant="secondary" onClick={() => void query.fetchNextPage()} isLoading={query.isFetchingNextPage} data-testid="picker-more">
          {t('hosted.conv.files.more')}
        </Button>
      )}
    </div>
  );
}
