import { describe, expect, it } from 'vitest';
import { factsOf, titleOf } from '../waitingWords';
import { item } from './waitingFixture';

const t = (key: string) => key;

describe('an office’s document request on the desk (MUT-2694)', () => {
  const client = { profileId: 'p', name: 'Cedar' };
  const row = (reason: string, count: number | null = null) => item('document_request', 'r', { client, count, at: null, opens: { kind: 'DOCUMENT_REQUEST', id: 'r', params: { reason } } });

  it('is named by its client, and says why it waits', () => {
    expect(titleOf('document_request', row('DECLINED'), t, 'en')).toContain('Cedar');
    expect(factsOf('document_request', row('DECLINED'), t, 'en')).toEqual(['hosted.docRequests.state.declined']);
    expect(factsOf('document_request', row('NOT_DELIVERED'), t, 'en')).toEqual(['hosted.docRequests.state.notDelivered']);
    expect(factsOf('document_request', row('TO_REVIEW', 2), t, 'en')).toEqual(['hosted.docRequests.doc.received: 2']);
    // A reason from a newer server says nothing rather than something wrong.
    expect(factsOf('document_request', row('LATER'), t, 'en')).toEqual([]);
  });

  it('on the client’s own page it is still the office that asks', () => {
    expect(titleOf('document_request', item('document_request', 'r', { party: 'Hadi Office', client: null }), t, 'en')).toBe('hosted.waiting.documentsFor');
  });
});
