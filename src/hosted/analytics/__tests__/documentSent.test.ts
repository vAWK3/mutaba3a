import { beforeEach, describe, expect, it, vi } from 'vitest';

const track = vi.hoisted(() => vi.fn());
vi.mock('../portalAnalytics', () => ({ trackPortal: track }));
import { trackDocumentSent } from '../documentSent';

/** MUT-1411: document_sent carries the channel and nothing else. */
describe('trackDocumentSent', () => {
  beforeEach(() => track.mockReset());
  it('sends exactly the contract properties', () => {
    trackDocumentSent('email');
    expect(track).toHaveBeenCalledWith('document_sent', { channel: 'email' });
  });
});
