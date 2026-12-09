import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { PDF_VIEW_REVOKE_MS, printPdfBlob } from '../issuedQueries';

/** MUT-1590: a hidden same-origin frame prints the counted copy; a browser that refuses gets the fallback (the viewer tab). */
describe('printPdfBlob', () => {
  beforeEach(() => {
    vi.useFakeTimers();
    URL.createObjectURL = vi.fn(() => 'blob:pdf');
    URL.revokeObjectURL = vi.fn();
  });
  afterEach(() => {
    vi.useRealTimers();
    document.body.innerHTML = '';
  });

  function frameWith(print: () => void) {
    const fallback = vi.fn();
    printPdfBlob(new Blob(['%PDF']), fallback);
    const frame = document.querySelector('iframe')!;
    const view = { addEventListener: vi.fn(), focus: vi.fn(), print };
    Object.defineProperty(frame, 'contentWindow', { value: view });
    frame.dispatchEvent(new Event('load'));
    return { frame, view, fallback };
  }

  it('prints through the frame, hidden from assistive tech, and revokes the URL later', () => {
    const print = vi.fn();
    const { frame, fallback } = frameWith(print);
    expect(frame).toHaveAttribute('aria-hidden', 'true');
    expect(print).toHaveBeenCalledTimes(1);
    expect(fallback).not.toHaveBeenCalled();
    vi.advanceTimersByTime(PDF_VIEW_REVOKE_MS);
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf');
    expect(document.querySelector('iframe')).toBeNull();
  });

  it('cleans up after afterprint', () => {
    const { view } = frameWith(vi.fn());
    const afterprint = view.addEventListener.mock.calls.find(([name]) => name === 'afterprint')![1] as () => void;
    afterprint();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:pdf');
  });

  it('falls back to the viewer when the browser refuses to print the frame', () => {
    const { fallback } = frameWith(() => {
      throw new Error('blocked');
    });
    expect(fallback).toHaveBeenCalledTimes(1);
    expect(document.querySelector('iframe')).toBeNull();
  });
});
