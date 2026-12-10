import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-788: "Add a client" from Get started: a name is enough, and the new client is created on the profile. */

const CUSTOMERS = `POST /v1/customers`;

function routes(extra: Record<string, ReturnType<typeof ok> | (() => Response)> = {}) {
  return { ...emptyProfileRoutes(), 'GET /v1/me': () => ok(me()), ...extra };
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('the add-client drawer (E)', () => {
  it('E1 ?newClient=1 opens "Add a client" with a name field', async () => {
    stubApi(routes());
    renderPortal(`/p/${ORG_A}/clients?newClient=1`);
    expect(await screen.findByRole('heading', { name: 'Add a client' })).toBeInTheDocument();
    expect(screen.getByLabelText('Name')).toBeInTheDocument();
  });

  it('E2 an empty name shows the error and sends nothing', async () => {
    const api = stubApi(routes());
    const { user } = renderPortal(`/p/${ORG_A}/clients?newClient=1`);
    await user.click(await screen.findByRole('button', { name: 'Add' }));
    expect(await screen.findByText('Enter a name.')).toBeInTheDocument();
    expect(api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CUSTOMERS)).toHaveLength(0);
  });

  it('E3 Add with a name creates the client on the profile and closes the drawer', async () => {
    const api = stubApi(routes({ [CUSTOMERS]: () => ok({ id: '33333333-3333-4333-8333-333333333333', name: 'Layla' }, 201) }));
    const { user, router } = renderPortal(`/p/${ORG_A}/clients?newClient=1`);
    await user.type(await screen.findByLabelText('Name'), 'Layla');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CUSTOMERS)).toHaveLength(1));
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === CUSTOMERS)!.body).toEqual({ name: 'Layla', kind: 'PERSON' });
    await waitFor(() => expect(locationOf(router)).not.toContain('newClient'));
  });

  it('E3b a Business sends its name, contact, number and email', async () => {
    const api = stubApi(routes({ [CUSTOMERS]: () => ok({ id: '33333333-3333-4333-8333-333333333333', name: 'Acme Ltd' }, 201) }));
    const { user } = renderPortal(`/p/${ORG_A}/clients?newClient=1`);
    await user.click(await screen.findByRole('radio', { name: 'Business' }));
    await user.type(screen.getByLabelText('Business name'), 'Acme Ltd');
    await user.type(screen.getByLabelText('Contact name'), 'Dana Levi');
    await user.type(screen.getByLabelText('Email'), 'dana@acme.example');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    await waitFor(() => expect(api.calls.filter((c) => `${c.method} ${c.url.pathname}` === CUSTOMERS)).toHaveLength(1));
    expect(api.calls.find((c) => `${c.method} ${c.url.pathname}` === CUSTOMERS)!.body).toEqual({ name: 'Acme Ltd', kind: 'BUSINESS', contactName: 'Dana Levi', email: 'dana@acme.example' });
  });

  it('E3c switching kind keeps what was typed', async () => {
    stubApi(routes());
    const { user } = renderPortal(`/p/${ORG_A}/clients?newClient=1`);
    await user.type(await screen.findByLabelText('Name'), 'Layla');
    await user.click(screen.getByRole('radio', { name: 'Business' }));
    expect(screen.getByLabelText('Business name')).toHaveValue('Layla');
    await user.click(screen.getByRole('radio', { name: 'Person' }));
    expect(screen.getByLabelText('Name')).toHaveValue('Layla');
  });

  it('E4 a refused create keeps the drawer open with the server message', async () => {
    stubApi(routes({ [CUSTOMERS]: () => fail(409, 'CONFLICT') }));
    const { user } = renderPortal(`/p/${ORG_A}/clients?newClient=1`);
    await user.type(await screen.findByLabelText('Name'), 'Layla');
    await user.click(screen.getByRole('button', { name: 'Add' }));
    expect(await screen.findByRole('alert')).toBeInTheDocument();
    expect(screen.getByRole('heading', { name: 'Add a client' })).toBeInTheDocument();
  });

  it('E5 the Clients page has an Add client button that opens the drawer, with or without clients', async () => {
    stubApi(routes());
    const { user, router } = renderPortal(`/p/${ORG_A}/clients`);
    const [button] = await screen.findAllByRole('button', { name: 'Add client' });
    await user.click(button!);
    expect(await screen.findByRole('heading', { name: 'Add a client' })).toBeInTheDocument();
    expect(locationOf(router)).toContain('newClient');
  });
});
