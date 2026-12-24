import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const pdfjs = vi.hoisted(() => ({ getDocument: vi.fn() }));
vi.mock('../../components/pdf/loadPdfjs', () => ({ loadPdfjs: async () => pdfjs }));

import { printPdfBlob } from '../issuedQueries';
import { printsPdfFramesBlank } from '../printPages';

const SAFARI = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/27.2 Safari/605.1.15';
const IPHONE_CHROME = 'Mozilla/5.0 (iPhone; CPU iPhone OS 27_0 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) CriOS/140.0 Mobile/15E148 Safari/604.1';
const CHROME = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/140.0.0.0 Safari/537.36';
const FIREFOX = 'Mozilla/5.0 (Macintosh; Intel Mac OS X 10.15; rv:140.0) Gecko/20100101 Firefox/140.0';

/** A Blob with the bytes read, which jsdom's own may lack. */
const pdfBlob = () => Object.assign(new Blob(['%PDF']), { arrayBuffer: async () => new ArrayBuffer(4) });

function pdfOf(numPages: number) {
  const page = { getViewport: () => ({ width: 1785, height: 2526 }), render: () => ({ promise: Promise.resolve() }) };
  pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages, getPage: async () => page }), destroy: async () => undefined });
}

describe('printing an issued PDF in Safari (MUT-2504)', () => {
  const print = vi.fn();
  beforeEach(() => {
    vi.spyOn(navigator, 'userAgent', 'get').mockReturnValue(SAFARI);
    vi.spyOn(HTMLCanvasElement.prototype, 'toDataURL').mockReturnValue('data:image/png;base64,AA==');
    const append = document.body.append.bind(document.body);
    vi.spyOn(document.body, 'append').mockImplementation((...nodes) => {
      append(...nodes);
      const view = document.querySelector('iframe')?.contentWindow as (Window & typeof globalThis) | null | undefined;
      if (!view) return;
      view.print = print;
      view.HTMLImageElement.prototype.decode = async () => undefined;
    });
  });
  afterEach(() => {
    vi.restoreAllMocks();
    print.mockReset();
    document.body.innerHTML = '';
  });

  it('draws every page, each on its own sheet, in a frame of real size, then prints', async () => {
    pdfOf(2);
    const fallback = vi.fn();
    printPdfBlob(pdfBlob(), fallback);
    await vi.waitFor(() => expect(print).toHaveBeenCalledTimes(1));
    const frame = document.querySelector('iframe')!;
    expect(parseInt(frame.style.width, 10)).toBeGreaterThan(700);
    expect(frame.style.visibility).not.toBe('hidden');
    const images = [...frame.contentDocument!.querySelectorAll('img')];
    expect(images.map((i) => i.getAttribute('src'))).toEqual(['data:image/png;base64,AA==', 'data:image/png;base64,AA==']);
    expect(images.map((i) => i.style.cssText.includes('break-before'))).toEqual([false, true]);
    expect(fallback).not.toHaveBeenCalled();
    frame.contentWindow!.dispatchEvent(new Event('afterprint'));
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('opens the viewer instead of printing a blank page when the PDF cannot be drawn', async () => {
    pdfjs.getDocument.mockReturnValue({ promise: Promise.reject(new Error('bad pdf')), destroy: async () => undefined });
    const fallback = vi.fn();
    printPdfBlob(pdfBlob(), fallback);
    await vi.waitFor(() => expect(fallback).toHaveBeenCalledTimes(1));
    expect(print).not.toHaveBeenCalled();
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('is for Safari and iPhone browsers only', () => {
    expect([SAFARI, IPHONE_CHROME, CHROME, FIREFOX].map((ua) => printsPdfFramesBlank(ua))).toEqual([true, true, false, false]);
  });
});
