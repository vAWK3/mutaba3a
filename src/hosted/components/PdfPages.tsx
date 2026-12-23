import { keepPreviousData, useQuery } from '@tanstack/react-query';
import type { PDFDocumentLoadingTask, PDFDocumentProxy, RenderTask } from 'pdfjs-dist';
import { useEffect, useRef, useState, type KeyboardEvent } from 'react';
import { Button } from '../../components/ui/Button';
import { useT } from '../../lib/i18n/core';
import { loadPdfjs } from './pdf/loadPdfjs';

const RESIZE_DEBOUNCE_MS = 150;
const LAZY_MARGIN_PX = 800;
const BYTES_GC_MS = 30 * 60 * 1000;
/** MUT-2107: a blob the server counted pages for (`X-Page-Count`). */
type CountedBlob = Blob & { pageCount?: number | null };
const A4_RATIO = '210 / 297';

type PageProps = { pdf: PDFDocumentProxy; index: number; width: number };

/** One page: a canvas drawn when it nears the viewport, redrawn when the width changes. */
function PdfPage({ pdf, index, width }: PageProps) {
  const holder = useRef<HTMLDivElement>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const [near, setNear] = useState(typeof IntersectionObserver === 'undefined');

  useEffect(() => {
    const el = holder.current;
    if (!el) return;
    if (typeof IntersectionObserver === 'undefined') return;
    const io = new IntersectionObserver((entries) => {
      if (entries.some((e) => e.isIntersecting)) setNear(true);
    }, { rootMargin: `${LAZY_MARGIN_PX}px` });
    io.observe(el);
    return () => io.disconnect();
  }, []);

  useEffect(() => {
    if (!near || width <= 0) return;
    let task: RenderTask | null = null;
    let cancelled = false;
    void (async () => {
      const page = await pdf.getPage(index + 1);
      const target = canvas.current;
      if (cancelled || !target) return;
      const base = page.getViewport({ scale: 1 });
      const dpr = window.devicePixelRatio || 1;
      const viewport = page.getViewport({ scale: (width / base.width) * dpr });
      target.width = Math.floor(viewport.width);
      target.height = Math.floor(viewport.height);
      target.style.width = `${width}px`;
      target.style.height = `${Math.floor(viewport.height / dpr)}px`;
      task = page.render({ canvas: target, viewport });
      await task.promise.catch(() => undefined);
    })();
    return () => {
      cancelled = true;
      task?.cancel();
    };
  }, [near, width, pdf, index]);

  return (
    <div ref={holder} className="hp-pdf-page">
      <canvas ref={canvas} aria-hidden="true" data-testid="pdf-page" />
    </div>
  );
}

/**
 * MUT-1610: an issued document's pages drawn on the page (pdf.js, lazy chunk), at the column width, no browser toolbar.
 * The bytes come from `fetchPdf` (the uncounted view copy) and stay in memory for the session. One focusable image
 * for assistive tech; a click, Enter or Space calls `onOpen` (the full-screen viewer).
 */
export function PdfPages({
  queryKey,
  fetchPdf,
  label,
  onOpen,
  keepPrevious = false,
  thumbnail = false,
  staleDelayMs = 0,
  onPageCount,
  messages,
}: {
  queryKey: readonly unknown[];
  fetchPdf: (signal?: AbortSignal) => Promise<CountedBlob>;
  label: string;
  onOpen?: () => void;
  keepPrevious?: boolean;
  thumbnail?: boolean;
  /** MUT-2107: the previous page dims only once the next has taken this long (the loader delay), not at once. */
  staleDelayMs?: number;
  /** MUT-2107: the server's page count for the bytes on screen, when it gave one. */
  onPageCount?: (pages: number | null) => void;
  /** MUT-2107: the failure words of the surface that draws it (keys); the default is the document's. */
  messages?: { failed: string; retry: string };
}) {
  const t = useT();
  // MUT-1615: `fetchPdf` gets the query's signal, so a superseded request is cancelled; `keepPrevious` keeps the last page
  // (dimmed) until the next is ready, so a change never blanks it; `thumbnail` is a picture only (no focus, no click).
  const bytes = useQuery({ queryKey: ['pdf-view', ...queryKey], queryFn: async ({ signal }) => {
      const blob = await fetchPdf(signal);
      return { buffer: await blob.arrayBuffer(), pages: blob.pageCount ?? null };
    },
    staleTime: Infinity, gcTime: BYTES_GC_MS, retry: false, ...(keepPrevious ? { placeholderData: keepPreviousData } : {}) });
  const [pdf, setPdf] = useState<PDFDocumentProxy | null>(null);
  const [dimmed, setDimmed] = useState(false);
  const [parseFailed, setParseFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [width, setWidth] = useState(0);
  const box = useRef<HTMLDivElement>(null);

  const pages = bytes.data?.pages ?? null;
  const placeholder = bytes.isPlaceholderData;
  const [wasPlaceholder, setWasPlaceholder] = useState(placeholder);
  if (wasPlaceholder !== placeholder) {
    setWasPlaceholder(placeholder);
    if (!placeholder) setDimmed(false);
  }
  useEffect(() => {
    if (!placeholder || staleDelayMs <= 0) return;
    const timer = setTimeout(() => setDimmed(true), staleDelayMs);
    return () => clearTimeout(timer);
  }, [placeholder, staleDelayMs]);
  useEffect(() => {
    if (bytes.data && !placeholder) onPageCount?.(pages);
  }, [bytes.data, placeholder, pages, onPageCount]);

  useEffect(() => {
    if (!bytes.data) return;
    let task: PDFDocumentLoadingTask | null = null;
    let gone = false;
    void loadPdfjs()
      .then((lib) => {
        if (gone) return null;
        task = lib.getDocument({ data: new Uint8Array(bytes.data.buffer.slice(0)) });
        return task.promise;
      })
      .then((d) => {
        if (d && !gone) setPdf(d);
      })
      .catch(() => {
        if (!gone) setParseFailed(true);
      });
    return () => {
      gone = true;
      void task?.destroy();
    };
  }, [bytes.data, attempt]);

  useEffect(() => {
    const el = box.current;
    if (!el) return;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const read = () => setWidth(Math.floor(el.getBoundingClientRect().width));
    read();
    if (typeof ResizeObserver === 'undefined') return;
    const ro = new ResizeObserver(() => {
      clearTimeout(timer);
      timer = setTimeout(read, RESIZE_DEBOUNCE_MS);
    });
    ro.observe(el);
    return () => {
      clearTimeout(timer);
      ro.disconnect();
    };
  }, []);

  const failed = bytes.isError || parseFailed;
  const offline = failed && typeof navigator !== 'undefined' && navigator.onLine === false;

  function onKey(e: KeyboardEvent) {
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onOpen?.();
    }
  }

  if (failed) {
    return (
      <div ref={box} className="hp-pdf hp-pdf-failed">
        {offline ? (
          <p className="hp-pdf-title">{label}</p>
        ) : (
          <>
            <p role="alert">{t(messages?.failed ?? 'hosted.pdfPages.failed')}</p>
            <Button type="button" variant="secondary" onClick={() => void (parseFailed ? (setParseFailed(false), setAttempt((n) => n + 1)) : bytes.refetch())}>
              {t(messages?.retry ?? 'hosted.pdfPages.retry')}
            </Button>
          </>
        )}
      </div>
    );
  }

  return (
    <div
      ref={box}
      className="hp-pdf"
      data-stale={(placeholder && (staleDelayMs <= 0 || dimmed)) || undefined}
      {...(thumbnail ? { 'aria-hidden': true } : { role: 'img', tabIndex: 0, 'aria-label': label, onClick: onOpen, onKeyDown: onKey })}
    >
      {pdf ? (
        Array.from({ length: pdf.numPages }, (_, i) => <PdfPage key={i} pdf={pdf} index={i} width={width} />)
      ) : (
        <div className="hp-pdf-skeleton" style={{ aspectRatio: A4_RATIO }} data-testid="pdf-skeleton" />
      )}
    </div>
  );
}
