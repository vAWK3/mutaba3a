import { describe, expect, it, vi } from 'vitest';
import { saveBlobAs } from '../download';

/** A download that has its bytes in hand (ADR-028): a file with its own name, through a temporary object URL, never a navigation. */
describe('saveBlobAs', () => {
  it('saves the blob under its name and releases the object URL later', () => {
    vi.useFakeTimers();
    const click = vi.spyOn(HTMLAnchorElement.prototype, 'click').mockImplementation(function (this: HTMLAnchorElement) {
      expect(this.download).toBe('mtb3a-export-2026-10-20.zip');
      expect(this.href).toBe('blob:mock-url');
    });

    saveBlobAs(new Blob(['x']), 'mtb3a-export-2026-10-20.zip');

    expect(click).toHaveBeenCalledOnce();
    expect(document.querySelector('a[download]')).toBeNull();
    expect(URL.revokeObjectURL).not.toHaveBeenCalled();
    vi.runAllTimers();
    expect(URL.revokeObjectURL).toHaveBeenCalledWith('blob:mock-url');
    vi.useRealTimers();
    click.mockRestore();
  });
});
