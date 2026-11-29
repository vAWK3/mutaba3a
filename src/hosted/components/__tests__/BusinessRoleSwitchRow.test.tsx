import { describe, it, expect, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider, useQuery } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MeProvider, ME_KEY } from '../../session/me';
import { me as meFixture } from '../../__tests__/harness';
import type { Me } from '../../api/client';
import { BusinessRoleSwitchRow } from '../BusinessRoleSwitchRow';

const api = vi.hoisted(() => ({ set: vi.fn() }));
vi.mock('../../api/client', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../api/client')>();
  return { ...real, api: { ...real.api, setBusinessRole: api.set } };
});

function withRoles(roles: { business: boolean; accountant: boolean; choiceMade: boolean } | undefined): Me {
  const base = meFixture();
  return { ...base, user: { ...base.user, ...(roles ? { roles } : {}) } } as Me;
}

/** Reads /v1/me from the cache, as AuthGate does, so a saved answer re-renders the switch. */
function FromCache() {
  const me = useQuery<Me>({ queryKey: ME_KEY, queryFn: () => new Promise<Me>(() => {}), staleTime: Infinity }).data;
  return me ? (
    <MeProvider me={me}>
      <BusinessRoleSwitchRow />
    </MeProvider>
  ) : null;
}

function wrap(initial: Me, language: 'en' | 'ar' = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  queryClient.setQueryData(ME_KEY, initial);
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <FromCache />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return queryClient;
}

beforeEach(() => {
  localStorage.clear();
  api.set.mockReset();
});

/** MUT-787 (ADR-363): You › Account's business switch. */
describe('BusinessRoleSwitchRow', () => {
  it('shows the business role from /v1/me and turns it on, putting the answer into /v1/me', async () => {
    api.set.mockResolvedValue({ business: true, accountant: false, choiceMade: true });
    const queryClient = wrap(withRoles({ business: false, accountant: false, choiceMade: true }));
    const toggle = screen.getByRole('switch', { name: 'A business' });
    expect(toggle).toHaveAttribute('aria-checked', 'false');
    await userEvent.click(toggle);
    expect(api.set).toHaveBeenCalledWith(true);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'true'));
    expect(queryClient.getQueryData<Me>(ME_KEY)?.user.roles).toEqual({ business: true, accountant: false, choiceMade: true });
  });

  it('turns it off and leaves the accountant role as the server has it', async () => {
    api.set.mockResolvedValue({ business: false, accountant: true, choiceMade: true });
    const queryClient = wrap(withRoles({ business: true, accountant: true, choiceMade: true }));
    const toggle = screen.getByRole('switch', { name: 'A business' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await userEvent.click(toggle);
    expect(api.set).toHaveBeenCalledWith(false);
    await waitFor(() => expect(toggle).toHaveAttribute('aria-checked', 'false'));
    expect(queryClient.getQueryData<Me>(ME_KEY)?.user.roles).toEqual({ business: false, accountant: true, choiceMade: true });
  });

  it('says so when the save failed, and keeps what /v1/me has', async () => {
    api.set.mockRejectedValue(new Error('down'));
    wrap(withRoles({ business: false, accountant: false, choiceMade: true }));
    const toggle = screen.getByRole('switch', { name: 'A business' });
    await userEvent.click(toggle);
    expect(await screen.findByRole('status')).toHaveTextContent("Couldn't save. Try again.");
    expect(toggle).toHaveAttribute('aria-checked', 'false');
  });

  it('is hidden on an API without roles', () => {
    wrap(withRoles(undefined));
    expect(screen.queryByRole('switch')).toBeNull();
  });

  it('reads in Arabic', () => {
    wrap(withRoles({ business: true, accountant: false, choiceMade: true }), 'ar');
    expect(screen.getByRole('switch', { name: 'عمل تجاري' })).toHaveAttribute('aria-checked', 'true');
  });

  it('never offers the accountant role', () => {
    wrap(withRoles({ business: false, accountant: true, choiceMade: true }));
    expect(screen.getAllByRole('switch')).toHaveLength(1);
  });
});
