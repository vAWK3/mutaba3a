import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';

/** BAR-38 (ADR-720): once the account is linked to Barmajiyat, the rows are the old ones and Manage opens the Barmajiyat page. */
vi.mock('@simplewebauthn/browser', async (importOriginal) => ({
  ...(await importOriginal<typeof import('@simplewebauthn/browser')>()),
  browserSupportsWebAuthn: () => true,
  browserSupportsWebAuthnAutofill: async () => false,
}));

const CHROME = { id: 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb', name: 'Chrome on Mac', createdAt: '2026-10-03T09:00:00.000Z', lastUsedAt: null, deviceType: 'singleDevice', backedUp: false, transports: [] };

beforeEach(() => vi.stubGlobal('__PASSKEY_RP_ID__', 'localhost'));
afterEach(() => vi.unstubAllGlobals());

function open(linked: boolean) {
  stubApi({ 'GET /v1/me': () => ok(me([profile()])), ...emptyProfileRoutes(), 'GET /v1/passkeys': () => ok({ items: [CHROME], limit: 10, barmajiyatLinked: linked }) });
  return renderPortal(`/p/${ORG_A}?passkeys=true`);
}

describe('the passkeys drawer and a Barmajiyat account', () => {
  it('linked: the old row says so, a Barmajiyat row has Manage, and Add opens the Barmajiyat page', async () => {
    const assign = vi.fn();
    vi.stubGlobal('location', { ...window.location, assign, origin: 'https://portal.example.test' });
    const { user } = open(true);
    const dialog = await screen.findByRole('dialog', { name: 'Passkeys' });
    expect(await within(dialog).findByText(/MTB3A \(old\)/)).toBeInTheDocument();
    expect(within(dialog).getByText(/linked/)).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Add a passkey' }));
    const url = new URL(assign.mock.calls[0]![0] as string);
    expect(url.searchParams.get('mode')).toBe('manage');
    expect(url.searchParams.get('add')).toBe('passkey');
    await user.click(within(dialog).getByRole('button', { name: 'Manage' }));
    expect(new URL(assign.mock.calls[1]![0] as string).searchParams.get('add')).toBeNull();
  });

  it('not linked: nothing changes', async () => {
    open(false);
    const dialog = await screen.findByRole('dialog', { name: 'Passkeys' });
    await within(dialog).findByText('Chrome on Mac');
    expect(within(dialog).queryByText(/MTB3A \(old\)/)).toBeNull();
    expect(within(dialog).queryByRole('button', { name: 'Manage' })).toBeNull();
  });
});
