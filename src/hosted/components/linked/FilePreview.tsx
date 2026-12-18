import { useEffect, useMemo, useRef } from 'react';
import { loadPdfjs } from '../pdf/loadPdfjs';

const PREVIEW_WIDTH_PX = 200;

/**
 * MUT-2200 (ux-refined §2.1): the picked file in the kind step: a photo as it is, a PDF's first page drawn once (pdf.js,
 * the lazy chunk). Decorative: the file's name is the label next to it. A file pdf.js cannot read leaves it out.
 */
export function FilePreview({ file }: { file: File }) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const isPdf = file.type === 'application/pdf';
  const url = useMemo(() => (isPdf ? null : URL.createObjectURL(file)), [file, isPdf]);

  useEffect(() => {
    if (!url) return undefined;
    return () => URL.revokeObjectURL(url);
  }, [url]);

  useEffect(() => {
    if (!isPdf) return undefined;
    let gone = false;
    void (async () => {
      try {
        const lib = await loadPdfjs();
        const doc = await lib.getDocument({ data: new Uint8Array(await file.arrayBuffer()) }).promise;
        const page = await doc.getPage(1);
        const target = canvas.current;
        if (gone || !target) return;
        const base = page.getViewport({ scale: 1 });
        const dpr = window.devicePixelRatio || 1;
        const viewport = page.getViewport({ scale: (PREVIEW_WIDTH_PX / base.width) * dpr });
        target.width = Math.floor(viewport.width);
        target.height = Math.floor(viewport.height);
        target.style.width = `${PREVIEW_WIDTH_PX}px`;
        target.style.height = `${Math.floor(viewport.height / dpr)}px`;
        await page.render({ canvas: target, viewport }).promise;
      } catch {
        // No preview: the name is enough.
      }
    })();
    return () => {
      gone = true;
    };
  }, [file, isPdf]);

  return (
    <div className="hp-link-preview" aria-hidden="true">
      {isPdf ? <canvas ref={canvas} data-testid="link-preview-pdf" /> : url && <img src={url} alt="" width={PREVIEW_WIDTH_PX} />}
    </div>
  );
}
