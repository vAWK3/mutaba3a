import { beforeEach, describe, expect, it, vi } from 'vitest';

const track = vi.hoisted(() => vi.fn());
vi.mock('../portalAnalytics', () => ({ trackPortal: track }));
import { trackDocumentSent } from '../documentSent';

/** MUT-1411 / MUT-1582: document_sent carries the channel and how many addresses, nothing else. */
describe('trackDocumentSent', () => {
  beforeEach(() => track.mockReset());
  it('sends exactly the contract properties', () => {
    trackDocumentSent('email');
    expect(track).toHaveBeenCalledWith('document_sent', { channel: 'email', recipients: 1 });
  });
  it('sends the number of addresses it went to', () => {
    trackDocumentSent('email', 3);
    expect(track).toHaveBeenCalledWith('document_sent', { channel: 'email', recipients: 3 });
  });
});
