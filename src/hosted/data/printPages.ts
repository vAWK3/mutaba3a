import { loadPdfjs } from '../components/pdf/loadPdfjs';

/** 216 dpi: the QR code on an issued document still scans from paper. */
const PRINT_SCALE = 3;
const A4_PX = { width: 794, height: 1123 };
/** The frame outlives `print()`: Safari can return from it before the dialog closes. */
const FRAME_TTL_MS = 10 * 60_000;

/** Safari on a Mac, iPhone or iPad (every iPhone browser is WebKit too): it prints a framed PDF blank (MUT-2504). */
export function printsPdfFramesBlank(userAgent: string = navigator.userAgent): boolean {
  return /AppleWebKit.*(Safari|Mobile)\//.test(userAgent) && !/Chrome|Chromium|Edg|Android/.test(userAgent);
}

/** Every page of the PDF as a PNG data URL (the portal's CSP allows `data:` images). */
async function drawPages(blob: Blob): Promise<string[]> {
  const lib = await loadPdfjs();
  const task = lib.getDocument({ data: new Uint8Array(await blob.arrayBuffer()) });
  try {
    const pdf = await task.promise;
    const pages: string[] = [];
    for (let n = 1; n <= pdf.numPages; n += 1) {
      const page = await pdf.getPage(n);
      const viewport = page.getViewport({ scale: PRINT_SCALE });
      const canvas = document.createElement('canvas');
      canvas.width = Math.floor(viewport.width);
      canvas.height = Math.floor(viewport.height);
      await page.render({ canvas, viewport, intent: 'print' }).promise;
      pages.push(canvas.toDataURL('image/png'));
      canvas.width = 0;
      canvas.height = 0;
    }
    return pages;
  } finally {
    void task.destroy();
  }
}

/**
 * MUT-2504: print a PDF as drawn pages, one per sheet, through a frame of real size kept off screen. Styles are set
 * through the CSSOM, since the frame inherits the portal's CSP, which refuses inline style sheets. Rejects when the
 * pages can't be drawn or the browser refuses, so the caller can open the viewer instead.
 */
export async function printDrawnPages(blob: Blob): Promise<void> {
  const pages = await drawPages(blob);
  if (pages.length === 0) throw new Error('no pages');
  const frame = document.createElement('iframe');
  frame.setAttribute('aria-hidden', 'true');
  frame.tabIndex = -1;
  frame.style.cssText = `position:fixed;top:0;left:-10000px;width:${A4_PX.width}px;height:${A4_PX.height}px;border:0`;
  document.body.append(frame);
  try {
    const view = frame.contentWindow as (Window & typeof globalThis) | null;
    const doc = frame.contentDocument;
    if (!view || !doc) throw new Error('no window');
    doc.body.style.margin = '0';
    try {
      const sheet = new view.CSSStyleSheet();
      sheet.replaceSync('@page { size: A4; margin: 0; }');
      doc.adoptedStyleSheets = [sheet];
    } catch {
      // No constructable style sheets: the browser's own margins apply and each page still fits its sheet.
    }
    const images = pages.map((src, i) => {
      const img = doc.createElement('img');
      img.alt = '';
      img.src = src;
      img.style.cssText = `display:block;width:100%;height:auto;max-height:99.5vh;object-fit:contain;${i > 0 ? 'break-before:page' : ''}`;
      doc.body.append(img);
      return img;
    });
    await Promise.all(images.map((img) => img.decode()));
    view.addEventListener('afterprint', () => frame.remove(), { once: true });
    window.setTimeout(() => frame.remove(), FRAME_TTL_MS);
    view.focus();
    view.print();
  } catch (error) {
    frame.remove();
    throw error;
  }
}
