import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ExpenseDrawer } from '../ExpenseDrawer';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2137: the switch is off for a new expense, on for one that has a customer or starts from one. */
const fetchMock = vi.fn();
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

vi.mock('../../session/me', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../session/me')>();
  return { ...actual, useMeOrNull: () => ({ user: { features: ['category_setup'] }, profiles: [] }) as never, useOptionalProfile: () => null };
});

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  fetchMock.mockReset();
  fetchMock.mockImplementation(async () => ok({ items: [] }));
});
afterEach(() => vi.unstubAllGlobals());

function renderDrawer(props: { initialClientId?: string; initialProjectId?: string } = {}) {
  render(
    <QueryClientProvider client={new QueryClient({ defaultOptions: { queries: { retry: false } } })}>
      <HostedLanguageProvider>
        <ExpenseDrawer profileId="org-1" mode="create" onClose={() => undefined} {...props} />
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

describe('Assign to a customer', () => {
  it('is off for a new expense: no customer field', async () => {
    renderDrawer();
    const toggle = await screen.findByRole('switch', { name: /Assign to a customer/ });
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByLabelText('Customer')).toBeNull();
  });

  it('turning it on shows the customer; off says it is removed when saved', async () => {
    const user = userEvent.setup();
    renderDrawer({ initialClientId: 'c1' });
    const toggle = await screen.findByRole('switch', { name: /Assign to a customer/ });
    expect(toggle.getAttribute('aria-checked')).toBe('true');
    expect(await screen.findByLabelText('Customer')).toBeTruthy();
    await user.click(toggle);
    expect(toggle.getAttribute('aria-checked')).toBe('false');
    expect(screen.queryByLabelText('Customer')).toBeNull();
    expect(screen.getByText('Removed when saved')).toBeTruthy();
    await user.click(toggle);
    expect(screen.queryByText('Removed when saved')).toBeNull();
    expect(await screen.findByLabelText('Customer')).toBeTruthy();
  });

  it('is on for an expense that is only on a project, so the project shows', async () => {
    renderDrawer({ initialProjectId: 'p1' });
    expect((await screen.findByRole('switch', { name: /Assign to a customer/ })).getAttribute('aria-checked')).toBe('true');
    expect(await screen.findByLabelText(/Matter|Project/)).toBeTruthy();
  });
});
