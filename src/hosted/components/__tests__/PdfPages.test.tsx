import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { FakeIntersectionObserver, installFakeIntersectionObserver } from '../../../test/intersectionObserver';
import { PdfPages } from '../PdfPages';

const pdfjs = vi.hoisted(() => ({
  getDocument: vi.fn(),
  render: vi.fn(),
  getPage: vi.fn(),
}));
vi.mock('../pdf/loadPdfjs', () => ({ loadPdfjs: async () => ({ getDocument: pdfjs.getDocument }) }));

/** MUT-1610: PdfPages with pdf.js mocked (no real canvas in jsdom). */
function fakeDocument(pages: number) {
  pdfjs.getPage.mockImplementation(async () => ({
    getViewport: ({ scale }: { scale: number }) => ({ width: 595 * scale, height: 842 * scale }),
    render: (args: unknown) => {
      pdfjs.render(args);
      return { promise: Promise.resolve(), cancel: vi.fn() };
    },
  }));
  pdfjs.getDocument.mockReturnValue({ promise: Promise.resolve({ numPages: pages, getPage: pdfjs.getPage }), destroy: vi.fn().mockResolvedValue(undefined) });
}

function renderPages(fetchPdf: () => Promise<Blob>, onOpen = vi.fn()) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
  render(
    <QueryClientProvider client={client}>
      <HostedLanguageProvider>
        <PdfPages queryKey={['doc-1']} fetchPdf={fetchPdf} label="Tax invoice 1047 PDF" onOpen={onOpen} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return onOpen;
}

// jsdom's Blob has no arrayBuffer()
const pdfBlob = () => Promise.resolve({ arrayBuffer: async () => new Uint8Array([37, 80, 68, 70]).buffer } as Blob);

const resize = vi.hoisted(() => ({ callbacks: [] as Array<() => void> }));
class FakeResizeObserver {
  constructor(callback: () => void) {
    resize.callbacks.push(callback);
  }
  observe() {}
  unobserve() {}
  disconnect() {}
}

beforeEach(() => {
  resize.callbacks = [];
  vi.stubGlobal('ResizeObserver', FakeResizeObserver);
  installFakeIntersectionObserver();
  vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 600, height: 0, top: 0, left: 0, right: 600, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(null);
  pdfjs.getDocument.mockReset();
  pdfjs.render.mockReset();
});
afterEach(() => {
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

describe('PdfPages', () => {
  it('shows a skeleton, then one canvas per page; the container is one labelled image', async () => {
    fakeDocument(3);
    renderPages(pdfBlob);
    expect(screen.getByTestId('pdf-skeleton')).toBeInTheDocument();
    expect(screen.getByRole('img', { name: 'Tax invoice 1047 PDF' })).toBeInTheDocument();
    await waitFor(() => expect(document.querySelectorAll('canvas')).toHaveLength(3));
    expect(document.querySelectorAll('canvas[aria-hidden="true"]')).toHaveLength(3);
  });

  it('draws a page only once it nears the viewport, at the container width', async () => {
    fakeDocument(2);
    renderPages(pdfBlob);
    await waitFor(() => expect(document.querySelectorAll('canvas')).toHaveLength(2));
    expect(pdfjs.render).not.toHaveBeenCalled();
    const first = document.querySelectorAll('.hp-pdf-page')[0]!;
    FakeIntersectionObserver.reportFor(first, true);
    await waitFor(() => expect(pdfjs.render).toHaveBeenCalledTimes(1));
    expect((document.querySelector('canvas') as HTMLCanvasElement).style.width).toBe('600px');
  });

  it('redraws at the new width after a resize, debounced', async () => {
    fakeDocument(1);
    renderPages(pdfBlob);
    await waitFor(() => expect(document.querySelectorAll('canvas')).toHaveLength(1));
    FakeIntersectionObserver.reportFor(document.querySelector('.hp-pdf-page')!, true);
    await waitFor(() => expect(pdfjs.render).toHaveBeenCalledTimes(1));
    vi.spyOn(HTMLElement.prototype, 'getBoundingClientRect').mockReturnValue({ width: 400, height: 0, top: 0, left: 0, right: 400, bottom: 0, x: 0, y: 0, toJSON: () => ({}) });
    resize.callbacks.forEach((cb) => cb());
    await waitFor(() => expect(pdfjs.render).toHaveBeenCalledTimes(2));
    expect((document.querySelector('canvas') as HTMLCanvasElement).style.width).toBe('400px');
  });

  it('opens on click, Enter and Space', async () => {
    fakeDocument(1);
    const onOpen = renderPages(pdfBlob);
    const image = screen.getByRole('img', { name: 'Tax invoice 1047 PDF' });
    await userEvent.click(image);
    image.focus();
    await userEvent.keyboard('{Enter}');
    await userEvent.keyboard(' ');
    expect(onOpen).toHaveBeenCalledTimes(3);
  });

  it('a failed fetch says so and Retry fetches again', async () => {
    fakeDocument(1);
    const fetchPdf = vi.fn<() => Promise<Blob>>().mockRejectedValueOnce(new Error('503')).mockImplementation(pdfBlob);
    renderPages(fetchPdf);
    expect(await screen.findByText("The PDF didn't load.")).toBeInTheDocument();
    await userEvent.click(screen.getByRole('button', { name: 'Retry' }));
    await waitFor(() => expect(document.querySelectorAll('canvas')).toHaveLength(1));
    expect(fetchPdf).toHaveBeenCalledTimes(2);
  });

  it('thumbnail (MUT-1615): drawn without being a button or taking focus', async () => {
    fakeDocument(1);
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
    const client = new QueryClient({ defaultOptions: { queries: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <HostedLanguageProvider>
          <PdfPages queryKey={['thumb']} fetchPdf={pdfBlob} label="" thumbnail />
        </HostedLanguageProvider>
      </QueryClientProvider>,
    );
    await waitFor(() => expect(document.querySelectorAll('canvas')).toHaveLength(1));
    const root = document.querySelector('.hp-pdf') as HTMLElement;
    expect(root).toHaveAttribute('aria-hidden', 'true');
    expect(root.getAttribute('tabindex')).toBeNull();
    expect(root.getAttribute('role')).toBeNull();
  });

  it('fetchPdf receives an abort signal (MUT-1615)', async () => {
    fakeDocument(1);
    const fetchPdf = vi.fn<(signal?: AbortSignal) => Promise<Blob>>().mockImplementation(pdfBlob);
    renderPages(fetchPdf as unknown as () => Promise<Blob>);
    await waitFor(() => expect(fetchPdf).toHaveBeenCalled());
    expect(fetchPdf.mock.calls[0]![0]).toBeInstanceOf(AbortSignal);
  });

  it('offline with nothing cached shows the title only', async () => {
    vi.spyOn(navigator, 'onLine', 'get').mockReturnValue(false);
    renderPages(() => Promise.reject(new Error('offline')));
    expect(await screen.findByText('Tax invoice 1047 PDF')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Retry' })).not.toBeInTheDocument();
  });
});
