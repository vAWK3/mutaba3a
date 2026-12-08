import { describe, it, expect, vi } from 'vitest';
import { HeldCreate } from '../heldCreate';

describe('HeldCreate (MUT-628)', () => {
  it('sends nothing until it is confirmed, and only once', async () => {
    const send = vi.fn().mockResolvedValue('saved');
    const held = new HeldCreate(send);
    held.start();
    expect(send).not.toHaveBeenCalled();
    const [a, b] = await Promise.all([held.confirm(), held.confirm()]);
    expect([a, b]).toEqual(['saved', 'saved']);
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ keepalive: false });
  });

  it('Undo sends nothing, now or later', async () => {
    const send = vi.fn().mockResolvedValue('saved');
    const held = new HeldCreate(send);
    held.start();
    expect(held.cancel()).toBe(true);
    window.dispatchEvent(new Event('pagehide'));
    await expect(held.confirm()).rejects.toThrow();
    expect(send).not.toHaveBeenCalled();
  });

  it('cannot be undone once it went out', async () => {
    const held = new HeldCreate(vi.fn().mockResolvedValue('saved'));
    await held.confirm();
    expect(held.cancel()).toBe(false);
  });

  it('a closing tab sends it with keepalive, once, and tells the caller it was backgrounded', async () => {
    const send = vi.fn().mockResolvedValue('saved');
    const onBackgrounded = vi.fn();
    const held = new HeldCreate(send, onBackgrounded);
    held.start();
    window.dispatchEvent(new Event('pagehide'));
    window.dispatchEvent(new Event('pagehide'));
    expect(send).toHaveBeenCalledTimes(1);
    expect(send).toHaveBeenCalledWith({ keepalive: true });
    expect(onBackgrounded).toHaveBeenCalledTimes(1);
    expect(held.sent).toBe(true);
    expect(held.cancel()).toBe(false);
  });

  it('a request refused as the tab closes does not become an unhandled rejection', async () => {
    const held = new HeldCreate(vi.fn().mockRejectedValue(new Error('offline')));
    held.start();
    window.dispatchEvent(new Event('pagehide'));
    await Promise.resolve();
    expect(held.sent).toBe(true);
  });

  it('stops listening once confirmed: a later pagehide sends nothing more', async () => {
    const send = vi.fn().mockResolvedValue('saved');
    const held = new HeldCreate(send);
    held.start();
    await held.confirm();
    window.dispatchEvent(new Event('pagehide'));
    expect(send).toHaveBeenCalledTimes(1);
  });
});
