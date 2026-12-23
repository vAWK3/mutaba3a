import { buyerName } from '../../data/buyerName';
import { useCallback, useEffect, useState } from 'react';
import { SegmentedControl } from '../../../components/ui/SegmentedControl';
import { Button } from '../../../components/ui/Button';
import { useLanguage } from '../../../lib/i18n/core';
import { useTp } from '../../../lib/i18n/plural';
import { trackPortal } from '../../analytics/portalAnalytics';
import { ReceiptCard } from '../../components/ReceiptCard';
import { Skeleton, Unreachable } from '../../components/QueryView';
import { isClientGone, useClientDocuments } from '../../data/clientBooksQueries';
import { DecimalAmount } from '../../format/DecimalAmount';
import { moneyDay, type KindFilter, type Period } from './clientBooksRules';
import { ClientDocumentPreview } from './ClientDocumentPreview';
import { DOCUMENTS_PAGE, kindOfSide, sideOf, stepIndex, type ClientDocument, type DocumentSide } from './clientDocumentsRules';

/**
 * MUT-1451: the client book's Entries as a gallery of the client's documents (receipts, issued documents and invoices
 * issued elsewhere), newest first, 48 a page. A card opens the preview drawer (`?doc=`) that steps through the list.
 * Read-only: nothing here adds, moves or deletes a document.
 */
const SIDES: readonly DocumentSide[] = ['all', 'income', 'expenses'];
const FILTER_EVENT_DEBOUNCE_MS = 1_000;

export interface ClientDocumentsGalleryProps {
  profileId: string;
  period: Period;
  kind: KindFilter | undefined;
  openKey: string | undefined;
  onKind: (kind: KindFilter | undefined) => void;
  onOpen: (key: string | undefined) => void;
  onGone: () => void;
}

export function ClientDocumentsGallery({ profileId, period, kind, openKey, onKind, onOpen, onGone }: ClientDocumentsGalleryProps) {
  const { t } = useLanguage();
  const tp = useTp();
  const side = sideOf(kind);
  const [target, setTarget] = useState(DOCUMENTS_PAGE);
  const docs = useClientDocuments(profileId, period, kind, target);
  const gone = isClientGone(docs.error) && docs.isError;

  useEffect(() => {
    if (gone) onGone();
  }, [gone, onGone]);

  const changeSide = (next: DocumentSide) => {
    setTarget(DOCUMENTS_PAGE);
    onKind(kindOfSide(next));
  };
  // The kind of filter, sent once the person stops changing it (as the receipts page does)
  const [sent, setSent] = useState(side);
  useEffect(() => {
    if (sent === side) return;
    const timer = window.setTimeout(() => {
      setSent(side);
      void trackPortal('client_documents_filtered', { kind: side });
    }, FILTER_EVENT_DEBOUNCE_MS);
    return () => window.clearTimeout(timer);
  }, [side, sent]);

  const openIndex = openKey ? docs.all.findIndex((doc) => doc.key === openKey) : -1;
  // A deep link to a document not read yet: read on until it shows, or drop it when the list ends without it
  const missing = openKey !== undefined && openIndex < 0 && !docs.isPending;
  useEffect(() => {
    if (!missing) return;
    // eslint-disable-next-line react-hooks/set-state-in-effect -- read on until a deep-linked document shows
    if (docs.hasMore) setTarget((n) => n + DOCUMENTS_PAGE);
    else onOpen(undefined);
  }, [missing, docs.hasMore, onOpen]);

  const step = useCallback(
    (delta: -1 | 1) => {
      const next = stepIndex(openIndex, delta, docs.all.length);
      const doc = next === null ? undefined : docs.all[next];
      if (doc) onOpen(doc.key);
      // The next one may not be read yet: ask for another page while the open one stays
      if (next !== null && delta > 0 && next >= target - 1) setTarget((n) => n + DOCUMENTS_PAGE);
    },
    [openIndex, docs.all, onOpen, target],
  );

  const total = side === 'all' ? docs.counts.income + docs.counts.expenses : side === 'income' ? docs.counts.income : docs.counts.expenses;
  const countLine =
    side === 'all'
      ? tp('hosted.clientBooks.gallery.countAll', total, { income: docs.counts.income, expenses: docs.counts.expenses })
      : tp('hosted.clientBooks.gallery.count', total);
  const openDoc = openIndex >= 0 ? docs.all[openIndex] : undefined;

  return (
    <div className="hp-client-docs">
      <div className="hp-client-docs-bar">
        <SegmentedControl<DocumentSide>
          ariaLabel={t('hosted.clientBooks.gallery.side.label')}
          value={side}
          onChange={changeSide}
          options={SIDES.map((value) => ({ value, label: t(`hosted.clientBooks.gallery.side.${value}`) }))}
        />
        {!docs.isPending && !docs.isError && <p className="hp-client-docs-count hp-muted">{countLine}</p>}
      </div>
      {docs.isError && !gone ? (
        <Unreachable onRetry={docs.refetch} />
      ) : docs.isPending ? (
        <Skeleton rows={4} />
      ) : docs.items.length === 0 && !docs.hasMore ? (
        <p className="hp-muted">{t(side === 'income' ? 'hosted.clientBooks.gallery.emptyIncome' : side === 'expenses' ? 'hosted.clientBooks.gallery.emptyExpenses' : 'hosted.clientBooks.gallery.empty')}</p>
      ) : (
        <>
          <ul className="hp-receipts-grid" aria-label={t('hosted.clientBooks.gallery.listLabel')}>
            {docs.items.map((doc) => (
              <DocumentCard key={doc.key} profileId={profileId} doc={doc} onOpen={() => onOpen(doc.key)} />
            ))}
          </ul>
          {docs.hasMore && (
            <Button variant="secondary" onClick={() => setTarget((n) => n + DOCUMENTS_PAGE)} disabled={docs.isFetchingMore}>
              {t(docs.isFetchingMore ? 'hosted.states.loadingMore' : 'hosted.states.showMore')}
            </Button>
          )}
        </>
      )}
      {openDoc && (
        <ClientDocumentPreview
          profileId={profileId}
          doc={openDoc}
          position={openIndex + 1}
          total={Math.max(total, docs.all.length)}
          onStep={step}
          canStep={{ previous: openIndex > 0, next: openIndex < docs.all.length - 1 }}
          onClose={() => onOpen(undefined)}
        />
      )}
    </div>
  );
}

function DocumentCard({ profileId, doc, onOpen }: { profileId: string; doc: ClientDocument; onOpen: () => void }) {
  const { t, language } = useLanguage();
  if (doc.kind === 'receipt') return <ReceiptCard profileId={profileId} item={doc.item} to={`/client-books/${profileId}`} onOpen={onOpen} />;
  const issued = doc.kind === 'issued';
  const type = issued ? t(`hosted.issue.types.${doc.item.docType}`) : '';
  const number = issued ? (doc.item.displayNumber ?? doc.item.number) : doc.item.number;
  const customer = issued ? buyerName(doc.item, t('hosted.common.walkInCustomer')) : '';
  return (
    <li className="hp-receipt-card hp-client-doc-tile" data-doc-kind={doc.kind}>
      <button type="button" className="hp-receipt-card-link hp-client-doc-tile-button press" onClick={onOpen}>
        <span className="hp-client-doc-tile-face">
          <span className="hp-client-doc-tile-type">{type}</span>
          <bdi className="hp-client-doc-tile-number" dir="ltr">
            {number}
          </bdi>
          {!issued && <span className="hp-receipt-chip">{t('hosted.clientBooks.gallery.elsewhere')}</span>}
        </span>
        <span className="hp-receipt-card-meta">
          <span className="hp-receipt-card-day">{moneyDay(doc.date, language)}</span>
          {issued && <DecimalAmount value={doc.item.gross} currency={doc.item.currency as never} />}
        </span>
        {customer && (
          <span className="hp-receipt-card-meta">
            <bdi dir="auto" className="hp-receipt-card-day">
              {customer}
            </bdi>
          </span>
        )}
      </button>
    </li>
  );
}
