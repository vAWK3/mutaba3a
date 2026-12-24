import { useEffect, useMemo, useRef, useState } from 'react';
import { BrandLoader } from '../../components/brand/BrandLoader';
import { DownloadIcon, FileIcon, PendingIcon } from '../../components/icons/generated';
import { useT } from '../../lib/i18n/core';
import { Drawer } from '../components/Drawer';
import { PdfPages } from '../components/PdfPages';
import { useToast } from '../components/Toast';
import { downloadNavigator } from '../data/download';
import { isImage, sizeParts, typeLabel } from './conversationFiles';
import { conversationsApi, type ThreadFile, type ThreadRef } from './conversationsApi';
import { useThreadFileUrl } from './useConversationFiles';

/**
 * MUT-1999: the file of a message, on both sides. In a bubble: a row (name, type, size) that opens the file once it is
 * checked, with Download beside it; an image shows as a picture. While the scan runs the row says so and does not open;
 * a blocked one names the file and does not open.
 */
export function FileMeta({ file }: { file: { mimeType: string; sizeBytes: number } }) {
  const t = useT();
  const size = sizeParts(file.sizeBytes);
  return (
    <span className="hp-conv-file-meta">
      {typeLabel(file.mimeType)} · {t(`hosted.conv.files.size.${size.unit}`, { value: size.value })}
    </span>
  );
}

export function MessageFile({ thread, file }: { thread: ThreadRef; file: ThreadFile }) {
  const t = useT();
  const [viewing, setViewing] = useState(false);
  const ready = file.state === 'ready';
  const picture = ready && isImage(file.mimeType);
  const thumb = useThreadFileUrl(thread, file.id, 'inline', picture);
  return (
    <div className="hp-conv-file" data-testid="conversation-file" data-state={file.state}>
      {picture && thumb.data && (
        <button type="button" className="hp-conv-file-picture press" aria-label={t('hosted.receipts.open', { name: file.filename })} onClick={() => setViewing(true)} data-testid="conversation-file-picture">
          <img src={thumb.data.url} alt="" loading="lazy" />
        </button>
      )}
      <div className="hp-conv-file-row">
        {ready ? (
          <button type="button" className="hp-conv-file-open press" aria-label={t('hosted.receipts.open', { name: file.filename })} onClick={() => setViewing(true)} data-testid="conversation-file-open">
            <FileIcon size={20} />
            <span className="hp-conv-file-text">
              <bdi>{file.filename}</bdi>
              <FileMeta file={file} />
            </span>
          </button>
        ) : (
          <div className="hp-conv-file-open">
            <FileIcon size={20} />
            <span className="hp-conv-file-text">
              <bdi>{file.filename}</bdi>
              <FileMeta file={file} />
            </span>
          </div>
        )}
        {ready && <DownloadFile thread={thread} file={file} />}
      </div>
      {file.state === 'checking' && (
        <span className="hp-conv-file-state" role="status" data-testid="conversation-file-checking">
          <PendingIcon size={14} /> {t('hosted.documents.scan.pending')}
        </span>
      )}
      {file.state === 'blocked' && (
        <span className="hp-conv-file-state hp-conv-file-state--blocked" data-testid="conversation-file-blocked">
          {t('hosted.documents.scan.infected')}
        </span>
      )}
      {viewing && <ThreadFileViewer thread={thread} file={file} onClose={() => setViewing(false)} />}
    </div>
  );
}

function useDownload(thread: ThreadRef, file: Pick<ThreadFile, 'id'>) {
  const t = useT();
  const toast = useToast();
  const [preparing, setPreparing] = useState(false);
  const run = async () => {
    setPreparing(true);
    try {
      // A link asked for when pressed, never a cached one that may have expired.
      const out = await conversationsApi.fileDownload(thread, file.id, 'attachment');
      await downloadNavigator.open(out.url, out.filename);
    } catch {
      toast(t('hosted.receipts.preview.downloadFailed'));
    } finally {
      setPreparing(false);
    }
  };
  return { preparing, run };
}

function DownloadFile({ thread, file }: { thread: ThreadRef; file: ThreadFile }) {
  const t = useT();
  const { preparing, run } = useDownload(thread, file);
  return (
    <button type="button" className="hp-conv-more press" aria-label={t('hosted.receipts.preview.download')} disabled={preparing} onClick={() => void run()} data-testid="conversation-file-download">
      <DownloadIcon size={18} />
    </button>
  );
}

/** The file large, over the conversation: an image, or a PDF in a frame; Download in the header. An expired link is asked for once more. */
export function ThreadFileViewer({ thread, file, onClose }: { thread: ThreadRef; file: ThreadFile; onClose: () => void }) {
  const t = useT();
  const inline = useThreadFileUrl(thread, file.id, 'inline', true);
  const { preparing, run } = useDownload(thread, file);
  const retried = useRef(false);
  const url = inline.data?.url;
  const onExpired = () => {
    if (retried.current) return;
    retried.current = true;
    void inline.refetch();
  };
  return (
    <Drawer title={file.filename} onClose={onClose} closeLabel={t('common.close')}>
      <figure className="hp-receipt-preview" aria-label={file.filename} data-testid="conversation-file-viewer">
        <div className="hp-receipt-preview-toolbar">
          <bdi className="hp-receipt-preview-name">{file.filename}</bdi>
          <button type="button" className="hp-link-button" onClick={() => void run()} disabled={preparing} data-testid="conversation-viewer-download">
            {t(preparing ? 'hosted.receipts.preview.preparing' : 'hosted.receipts.preview.download')}
          </button>
        </div>
        <div className="hp-receipt-preview-frame">
          {inline.isError ? (
            <p className="hp-muted" role="alert">
              {t('hosted.conv.files.previewFailed')}
            </p>
          ) : !url ? (
            <div className="loading loading--section">
              <BrandLoader size={40} />
            </div>
          ) : file.mimeType === 'application/pdf' ? (
            <iframe src={url} title={file.filename} className="hp-receipt-pdf" />
          ) : (
            <img src={url} alt={file.filename} onError={onExpired} />
          )}
        </div>
      </figure>
    </Drawer>
  );
}

/** The big preview of a file about to be sent: the person's own bytes (an object URL) or a document already stored (its inline link). */
export function PendingPreview({ file, thread, stored }: { file: File | null; thread: ThreadRef; stored: ThreadFile | null }) {
  const t = useT();
  const blob = useMemo(() => (file ? URL.createObjectURL(file) : null), [file]);
  useEffect(() => () => (blob ? URL.revokeObjectURL(blob) : undefined), [blob]);
  const remote = useThreadFileUrl(thread, stored?.id ?? '', 'inline', stored !== null);
  const url = blob ?? remote.data?.url ?? null;
  const mimeType = file?.type ?? stored?.mimeType ?? 'application/pdf';
  const name = file?.name ?? stored?.filename ?? '';
  if (remote.isError) return <p className="hp-muted" role="alert">{t('hosted.conv.files.previewFailed')}</p>;
  if (!url) {
    return (
      <div className="loading loading--section">
        <BrandLoader size={40} />
      </div>
    );
  }
  return (
    <div className="hp-conv-big" data-testid="file-preview-big">
      {mimeType !== 'application/pdf' ? (
        <img src={url} alt={name} />
      ) : file ? (
        <PdfPages queryKey={['pending', file.name, String(file.size), String(file.lastModified)]} fetchPdf={async () => file} label={name} />
      ) : (
        <iframe src={url} title={name} className="hp-receipt-pdf" />
      )}
    </div>
  );
}
