import { RecordQuestionSection } from '../../inquiries/RecordQuestionSection';
import { subjectOfDocument } from '../../inquiries/inquiryRules';
import { useEffect, useRef, useState, type PointerEvent as ReactPointerEvent } from 'react';
import { useQuery } from '@tanstack/react-query';
import { BrandLoader } from '../../../components/brand/BrandLoader';
import { Button } from '../../../components/ui/Button';
import { getDirection, useLanguage } from '../../../lib/i18n/core';
import { useMediaQuery } from '../../../lib/motion/mediaQuery';
import { api } from '../../api/client';
import { trackPortal } from '../../analytics/portalAnalytics';
import { Drawer } from '../../components/Drawer';
import { ReceiptPreview } from '../../components/ReceiptPreview';
import { downloadNavigator, saveBlobAs } from '../../data/download';
import { profileKey } from '../../session/me';
import { arrowDelta, isPreviewable, type ClientDocument } from './clientDocumentsRules';

/**
 * MUT-1451: one client document, read-only, in the portal's side drawer with ‹ › to step through the gallery's list.
 * Receipts reuse the owner's `ReceiptPreview`; an issued document is its PDF in a frame (a view copy, which counts
 * nothing); an invoice issued elsewhere is its file. A file the browser can't draw is its name and Download only.
 * ←/→ step (mirrored in right-to-left), a sideways drag on a touch screen steps, a flick down closes.
 */
const SWIPE_PX = 64;
const FLICK_PX = 96;
const AXIS_RATIO = 1.5;

export interface ClientDocumentPreviewProps {
  profileId: string;
  doc: ClientDocument;
  /** 1-based place in the list and the list's size. */
  position: number;
  total: number;
  onStep: (delta: -1 | 1) => void;
  canStep: { previous: boolean; next: boolean };
  onClose: () => void;
}

export function ClientDocumentPreview({ profileId, doc, position, total, onStep, canStep, onClose }: ClientDocumentPreviewProps) {
  const { t, language } = useLanguage();
  const rtl = getDirection(language) === 'rtl';
  const narrow = useMediaQuery('(max-width: 600px)');
  const touch = useRef<{ x: number; y: number } | null>(null);

  useEffect(() => {
    void trackPortal('client_document_previewed', { kind: doc.kind });
  }, [doc.key, doc.kind]);

  useEffect(() => {
    const onKey = (event: KeyboardEvent) => {
      // The question's own field keeps its arrows.
      if (event.target instanceof HTMLElement && event.target.closest('input, textarea')) return;
      if (event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey) return;
      const delta = arrowDelta(event.key, rtl);
      if (delta === null || (delta < 0 ? !canStep.previous : !canStep.next)) return;
      event.preventDefault();
      onStep(delta);
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [rtl, canStep.previous, canStep.next, onStep]);

  const onPointerDown = (event: ReactPointerEvent) => {
    touch.current = event.pointerType === 'mouse' ? null : { x: event.clientX, y: event.clientY };
  };
  const onPointerUp = (event: ReactPointerEvent) => {
    const start = touch.current;
    touch.current = null;
    if (!start) return;
    const dx = event.clientX - start.x;
    const dy = event.clientY - start.y;
    if (Math.abs(dx) >= SWIPE_PX && Math.abs(dx) > Math.abs(dy) * AXIS_RATIO) {
      // A drag toward the start edge shows the next document (the way a page turns).
      const delta = (dx < 0) !== rtl ? 1 : -1;
      if (delta < 0 ? canStep.previous : canStep.next) onStep(delta);
    } else if (narrow && dy >= FLICK_PX && dy > Math.abs(dx) * AXIS_RATIO) {
      onClose();
    }
  };

  const previous = rtl ? '›' : '‹';
  const next = rtl ? '‹' : '›';
  return (
    <Drawer title={t('hosted.clientBooks.gallery.title')} onClose={onClose} closeLabel={t('hosted.clientBooks.gallery.close')}>
      <div className="hp-client-doc-preview" onPointerDown={onPointerDown} onPointerUp={onPointerUp} onPointerCancel={() => (touch.current = null)}>
        <div className="hp-client-doc-steps">
          <Button type="button" variant="secondary" size="sm" onClick={() => onStep(-1)} disabled={!canStep.previous} aria-label={t('hosted.clientBooks.gallery.previous')}>
            <span aria-hidden="true">{previous}</span>
          </Button>
          <span className="hp-client-doc-position" aria-live="polite">
            {t('hosted.clientBooks.gallery.position', { index: position, count: total })}
          </span>
          <Button type="button" variant="secondary" size="sm" onClick={() => onStep(1)} disabled={!canStep.next} aria-label={t('hosted.clientBooks.gallery.next')}>
            <span aria-hidden="true">{next}</span>
          </Button>
        </div>
        <DocumentBody key={doc.key} profileId={profileId} doc={doc} />
        <RecordQuestionSection key={`q-${doc.key}`} side="accountant" profileId={profileId} subject={subjectOfDocument(doc)} facts={{ expense: doc.kind === 'receipt', hasFile: true }} place="gallery" />
      </div>
    </Drawer>
  );
}

function DocumentBody({ profileId, doc }: { profileId: string; doc: ClientDocument }) {
  if (doc.kind === 'receipt') {
    return isPreviewable(doc.item.mimeType) ? <ReceiptPreview profileId={profileId} receipt={doc.item} /> : <DownloadOnly name={doc.item.filename} fetchFile={() => api.libraryReceiptDownload(profileId, doc.item.id)} />;
  }
  if (doc.kind === 'issued') return <IssuedBody profileId={profileId} id={doc.item.id} name={`${doc.item.docType}-${doc.item.displayNumber ?? doc.item.number}.pdf`} />;
  return <ExternalBody profileId={profileId} id={doc.item.id} name={doc.item.filename} mimeType={doc.item.mimeType} />;
}

/** The name and Download only: nothing the browser can draw. */
function DownloadOnly({ name, fetchFile }: { name: string; fetchFile: () => Promise<{ url: string; filename?: string }> }) {
  const { t } = useLanguage();
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  async function download() {
    setBusy(true);
    setFailed(false);
    try {
      const file = await fetchFile();
      await downloadNavigator.open(file.url, file.filename ?? name);
    } catch {
      setFailed(true);
    } finally {
      setBusy(false);
    }
  }
  return (
    <div className="hp-client-doc-file">
      <bdi className="hp-client-doc-file-name" dir="auto">
        {name}
      </bdi>
      <Button type="button" variant="secondary" onClick={() => void download()} isLoading={busy}>
        {t('hosted.clientBooks.gallery.download')}
      </Button>
      {failed && (
        <p className="hp-field-error" role="alert">
          {t('hosted.clientBooks.gallery.failed')}
        </p>
      )}
    </div>
  );
}

function Loading() {
  return (
    <div className="loading loading--section">
      <BrandLoader size={40} />
    </div>
  );
}

function Failed() {
  const { t } = useLanguage();
  return (
    <p className="hp-muted" role="alert">
      {t('hosted.clientBooks.gallery.failed')}
    </p>
  );
}

/** An issued document's PDF, read as a view copy and shown from an object URL that is released with it. */
function IssuedBody({ profileId, id, name }: { profileId: string; id: string; name: string }) {
  const { t } = useLanguage();
  const pdf = useQuery({ queryKey: profileKey(profileId, 'clientBook', 'documents', 'pdf', id), queryFn: () => api.viewPdf(profileId, id), staleTime: Infinity, gcTime: 0, retry: false });
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    if (!pdf.data) return;
    const objectUrl = URL.createObjectURL(pdf.data);
    // eslint-disable-next-line react-hooks/set-state-in-effect -- an object URL is made from the blob and released with it
    setUrl(objectUrl);
    return () => URL.revokeObjectURL(objectUrl);
  }, [pdf.data]);
  if (pdf.isError) return <Failed />;
  if (!url || !pdf.data) return <Loading />;
  const blob = pdf.data;
  return (
    <figure className="hp-receipt-preview">
      <div className="hp-receipt-preview-toolbar">
        <bdi className="hp-receipt-preview-name">{name}</bdi>
        <button type="button" className="hp-link-button" onClick={() => saveBlobAs(blob, name)}>
          {t('hosted.clientBooks.gallery.download')}
        </button>
      </div>
      <div className="hp-receipt-preview-frame">
        <iframe src={url} title={name} className="hp-receipt-pdf" />
      </div>
    </figure>
  );
}

/** An invoice issued elsewhere: its file from a signed URL (a PDF in a frame, an image as is). */
function ExternalBody({ profileId, id, name, mimeType }: { profileId: string; id: string; name: string; mimeType: string }) {
  const { t } = useLanguage();
  const file = useQuery({ queryKey: profileKey(profileId, 'clientBook', 'documents', 'file', id), queryFn: () => api.externalInvoiceFile(profileId, id), staleTime: 0, retry: false, enabled: isPreviewable(mimeType) });
  if (!isPreviewable(mimeType)) return <DownloadOnly name={name} fetchFile={() => api.externalInvoiceFile(profileId, id)} />;
  if (file.isError) return <Failed />;
  if (!file.data) return <Loading />;
  const url = file.data.url;
  return (
    <figure className="hp-receipt-preview">
      <div className="hp-receipt-preview-toolbar">
        <bdi className="hp-receipt-preview-name">{name}</bdi>
        <button type="button" className="hp-link-button" onClick={() => void downloadNavigator.open(url, name)}>
          {t('hosted.clientBooks.gallery.download')}
        </button>
      </div>
      <div className="hp-receipt-preview-frame">{mimeType === 'application/pdf' ? <iframe src={url} title={name} className="hp-receipt-pdf" /> : <img src={url} alt={name} />}</div>
    </figure>
  );
}
