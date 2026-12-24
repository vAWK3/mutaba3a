import { QueryClient } from '@tanstack/react-query';
import type { AnyRouter } from '@tanstack/react-router';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ApiError } from '../../api/client';
import { SESSION_CHANNEL } from '../channel';
import { endSession } from '../endSession';
import { ME_KEY } from '../me';
import { setSignedIn, signedIn, subscribeSignedIn, watchSignedIn } from '../signedIn';

describe('signedIn', () => {
  let client: QueryClient;
  let stop: () => void;
  const answer = (queryFn: () => Promise<unknown>) => client.fetchQuery({ queryKey: ME_KEY, queryFn, retry: false }).catch(() => undefined);

  beforeEach(() => {
    setSignedIn('unknown');
    client = new QueryClient();
    stop = watchSignedIn(client);
  });
  afterEach(() => stop());

  it('is unknown until /v1/me answers, then in; an expired session, asked again, is still the same person', async () => {
    client.setQueryData(['p', 'x'], 1);
    expect(signedIn()).toBe('unknown');
    await answer(async () => ({ user: {} }));
    expect(signedIn()).toBe('in');
    client.clear();
    await answer(() => Promise.reject(new ApiError(401, 'SESSION_EXPIRED', 'no')));
    expect(signedIn()).toBe('in');
  });

  it('a 401 is out; a server that could not be reached says nothing', async () => {
    await answer(() => Promise.reject(new ApiError(0, 'NETWORK', 'offline')));
    expect(signedIn()).toBe('unknown');
    await answer(() => Promise.reject(new ApiError(401, 'UNAUTHENTICATED', 'no')));
    expect(signedIn()).toBe('out');
  });

  it('a sign-out is out, and the next sign-in is in', () => {
    client.setQueryData(ME_KEY, { user: {} });
    endSession(client, { navigate: vi.fn() } as unknown as AnyRouter, { reason: 'signed_out' });
    expect(signedIn()).toBe('out');
    client.setQueryData(ME_KEY, { user: {} });
    expect(signedIn()).toBe('in');
  });

  it("another tab's sign-out is out here too, and each change is told once", async () => {
    client.setQueryData(ME_KEY, { user: {} });
    const listener = vi.fn();
    const unsubscribe = subscribeSignedIn(listener);
    const other = new BroadcastChannel(SESSION_CHANNEL);
    other.postMessage('signed_out');
    await vi.waitFor(() => expect(signedIn()).toBe('out'));
    expect(listener).toHaveBeenCalledTimes(1);
    unsubscribe();
    other.close();
  });
});
