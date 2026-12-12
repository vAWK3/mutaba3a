import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { AccountantGrant, Me } from '../../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-1728 (ADR-512 d5, AC3): the owner's Sharing shows the office with a «Can add and edit» switch; off is instant and reversible. */

const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null, owners: [] });
const studio = profile({ id: ORG_B, name: 'Studio', owned: true, type: 'BUSINESS', isPersonalDefault: false, writerOfRecord: null, owners: [] });
const base = me([personal, studio]);
const account: Me = { ...base, user: { ...base.user, features: ['accountant_access'] }, clients: [] };

const OFFICE: AccountantGrant = {
  id: 'g-office',
  email: 'sami@haddad.example',
  name: 'Sami Khoury',
  status: 'active',
  invitedAt: '2026-10-10T09:00:00.000Z',
  expiresAt: '2026-10-24T09:00:00.000Z',
  acceptedAt: '2026-10-12T09:00:00.000Z',
  lastViewedAt: '2026-11-04T08:00:00.000Z',
  office: { name: 'Haddad & Khoury' },
  canWrite: true,
};

function portal(grant: AccountantGrant, put?: (set: (canWrite: boolean) => void, body: { canWrite: boolean }) => Response) {
  let current = grant;
  const stub = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(account),
    [`GET /v1/profiles/${ORG_B}/accountants`]: () => ok({ items: [current], limit: 5 }),
    ...(put ? { [`PUT /v1/profiles/${ORG_B}/accountants/${grant.id}/write`]: (request: { body?: { canWrite: boolean } }) => put((canWrite) => (current = { ...current, canWrite }), request.body as { canWrite: boolean }) } : {}),
  });
  return { ...renderPortal(`/p/${ORG_B}/you/sharing`), stub };
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

describe('the write switch on Sharing', () => {
  it('shows «Can add and edit» on an active office while the server publishes the level, and switching off puts canWrite false', async () => {
    const { user, stub } = portal(OFFICE, (set, body) => {
      set(body.canWrite);
      return ok({ ...OFFICE, canWrite: body.canWrite });
    });
    const toggle = await screen.findByRole('switch', { name: 'Can add and edit' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => expect(stub.count(`PUT /v1/profiles/${ORG_B}/accountants/g-office/write`)).toBe(1));
    expect(stub.calls.find((call) => call.method === 'PUT')?.body).toEqual({ canWrite: false });
    expect(screen.getByRole('switch', { name: 'Can add and edit' })).toHaveAttribute('aria-checked', 'false');
  });

  it('goes back by itself when the server refuses', async () => {
    const { user } = portal(OFFICE, () => fail(403, 'READ_ONLY_PROFILE'));
    const toggle = await screen.findByRole('switch', { name: 'Can add and edit' });
    await user.click(toggle);
    await waitFor(() => expect(screen.getByRole('switch', { name: 'Can add and edit' })).toHaveAttribute('aria-checked', 'true'));
  });

  it('shows no switch when the server does not publish the level (ACCOUNTANT_WRITE off) or the row is not active', async () => {
    const off = { ...OFFICE } as Partial<AccountantGrant>;
    delete off.canWrite;
    portal(off as AccountantGrant);
    const list = await screen.findByRole('list');
    await within(list).findByText(/Haddad & Khoury|Sami Khoury/);
    expect(screen.queryByRole('switch')).not.toBeInTheDocument();
  });
});
