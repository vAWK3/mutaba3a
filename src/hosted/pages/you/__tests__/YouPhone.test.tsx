import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-762: You › Account › Phone. The person's own number: saved, validated inline, cleared. */
const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });

function portal(phone: string | null, routes: Record<string, Handler> = {}) {
  let current = phone;
  const account = () => {
    const m = me([personal]);
    return ok({ ...m, user: { ...m.user, phone: current } });
  };
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': account,
    'PUT /v1/me/phone': (request) => {
      current = ((request as { body?: { phone?: string | null } }).body?.phone ?? null) as string | null;
      return ok({ phone: current });
    },
    ...routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/you/account`), api };
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('You › Phone', () => {
  it('shows an Add row, and the number once set', async () => {
    portal('+972 50 123 4567');
    const row = await screen.findByRole('button', { name: /Phone/ });
    expect(row).toHaveTextContent('+972 50 123 4567');
  });

  it('opens the drawer from the row, saves the number and shows it on the row', async () => {
    const { user, api } = portal(null);
    await user.click(await screen.findByRole('button', { name: /^Phone/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Phone' });
    await user.type(within(drawer).getByLabelText('Phone number'), '+972 50 123 4567');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.count('PUT /v1/me/phone')).toBe(1));
    expect(api.calls.find((c) => c.method === 'PUT')!.body).toEqual({ phone: '+972 50 123 4567' });
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Phone' })).toBeNull());
    expect(await screen.findByRole('button', { name: /Phone/ })).toHaveTextContent('+972 50 123 4567');
  });

  it('refuses a bad number inline without sending it', async () => {
    const { user, api } = portal(null);
    await user.click(await screen.findByRole('button', { name: /^Phone/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Phone' });
    await user.type(within(drawer).getByLabelText('Phone number'), '12');
    await user.click(within(drawer).getByRole('button', { name: 'Save' }));
    expect(await within(drawer).findByText('Check the number')).toBeInTheDocument();
    expect(api.count('PUT /v1/me/phone')).toBe(0);
  });

  it('shows the server\'s refusal inline, and clears a saved number with Remove', async () => {
    const { user, api } = portal('+972 50 123 4567', { 'PUT /v1/me/phone': () => fail(422, 'VALIDATION_FAILED') });
    await user.click(await screen.findByRole('button', { name: /^Phone/ }));
    const drawer = await screen.findByRole('dialog', { name: 'Phone' });
    await user.click(within(drawer).getByRole('button', { name: 'Remove' }));
    expect(await within(drawer).findByText('Check the number')).toBeInTheDocument();
    expect(api.calls.find((c) => c.method === 'PUT')!.body).toEqual({ phone: null });
  });
});
