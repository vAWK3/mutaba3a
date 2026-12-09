import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDF_VIEW_REVOKE_MS, viewPdfInTab } from '../issuedQueries';

/** MUT-1583: the tab opens inside the click, fills after the fetch, downloads nothing, and the blob URL outlives the load. */
const OPTIONS = { title: 'Tax invoice 1', loadingLabel: 'Loading...', dir: 'ltr' as const };

function fakeTab() {
  const doc = document.implementation.createHTMLDocument('');
  return { document: doc, closed: false, close: vi.fn() };
}

describe('viewPdfInTab', () => {
  let tab: ReturnType<typeof fakeTab>;
  let open: ReturnType<typeof vi.fn>;

  beforeEach(() => {
    vi.useFakeTimers();
    tab = fakeTab();
    open = vi.fn(() => tab);
    vi.stubGlobal('open', open);
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
  });

  it('opens the tab before the fetch, with the title, the direction and the loading label', async () => {
    let resolve!: (b: Blob) => void;
    const pending = viewPdfInTab(() => new Promise<Blob>((r) => (resolve = r)), { ...OPTIONS, dir: 'rtl' });
    expect(open).toHaveBeenCalledWith('', '_blank');
    expect(tab.document.title).toBe('Tax invoice 1');
    expect(tab.document.documentElement.dir).toBe('rtl');
    expect(tab.document.body.textContent).toBe('Loading...');
    resolve(new Blob(['%PDF'], { type: 'application/pdf' }));
    await pending;
  });

  it('fills the tab with the PDF full screen and downloads nothing', async () => {
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click');
    await viewPdfInTab(async () => new Blob(['%PDF'], { type: 'application/pdf' }), OPTIONS);
    const frame = tab.document.querySelector('iframe')!;
    expect(frame.getAttribute('src')).toBe('blob:pdf');
    expect(tab.document.body.textContent).toBe('');
    expect(click).not.toHaveBeenCalled();
  });

  it('revokes the blob URL after the tab has loaded it, not before', async () => {
    await viewPdfInTab(async () => new Blob(['%PDF']), OPTIONS);
    vi.advanceTimersByTime(PDF_VIEW_REVOKE_MS * 2);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    tab.document.querySelector('iframe')!.dispatchEvent(new Event('load'));
    vi.advanceTimersByTime(PDF_VIEW_REVOKE_MS - 1);
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.advanceTimersByTime(1);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf');
  });

  it('closes the tab and rethrows when the fetch fails', async () => {
    await expect(viewPdfInTab(async () => Promise.reject(new Error('boom')), OPTIONS)).rejects.toThrow('boom');
    expect(tab.close).toHaveBeenCalled();
  });

  it('saves the file when the browser blocks the tab', async () => {
    open.mockReturnValue(null);
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(() => undefined);
    await viewPdfInTab(async () => new Blob(['%PDF']), OPTIONS);
    expect(click).toHaveBeenCalledTimes(1);
  });
});
