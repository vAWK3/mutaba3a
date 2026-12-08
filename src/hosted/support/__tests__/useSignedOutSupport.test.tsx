import type { ReactNode } from 'react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { renderHook, waitFor } from '@testing-library/react';
import { api, type SelfServiceDoors } from '../../api/client';
import { CLOSED_DOORS } from '../../session/selfServiceDoors';
import { useSignedOutSupport } from '../useSignedOutSupport';

/** MUT-1467 (AC16 of MUT-1384): the signed-out Ask shows only when /v1/self-service says `support: true`. */

function shows(doors: Partial<SelfServiceDoors> | null, enabled = true) {
  const spy = vi.spyOn(api, 'selfService');
  if (doors) spy.mockResolvedValue({ ...CLOSED_DOORS, ...doors });
  else spy.mockRejectedValue(new Error('offline'));
  const client = new QueryClient();
  const wrapper = ({ children }: { children: ReactNode }) => <QueryClientProvider client={client}>{children}</QueryClientProvider>;
  return { spy, hook: renderHook(() => useSignedOutSupport(enabled), { wrapper }) };
}

afterEach(() => vi.restoreAllMocks());

describe('useSignedOutSupport', () => {
  it('shows the signed-out Ask when the server says support: true', async () => {
    const { hook } = shows({ support: true });
    await waitFor(() => expect(hook.result.current).toBe(true));
  });

  it('hides it when support is false', async () => {
    const { spy, hook } = shows({ support: false });
    await waitFor(() => expect(spy).toHaveBeenCalled());
    expect(hook.result.current).toBe(false);
  });

  it('hides it when the server cannot be reached, or does not name support', async () => {
    const down = shows(null);
    await waitFor(() => expect(down.spy).toHaveBeenCalled());
    expect(down.hook.result.current).toBe(false);
    vi.restoreAllMocks();
    const older = shows({ support: undefined } as unknown as Partial<SelfServiceDoors>);
    await waitFor(() => expect(older.spy).toHaveBeenCalled());
    expect(older.hook.result.current).toBe(false);
  });

  it('asks nothing while disabled', () => {
    const { spy, hook } = shows({ support: true }, false);
    expect(hook.result.current).toBe(false);
    expect(spy).not.toHaveBeenCalled();
  });
});
