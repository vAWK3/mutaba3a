import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-2134 (epic MUT-2120, ADR-638, wireframe A): the first expense or income, with two or more shown profiles and no
 * default, asks once where logging starts. Through the real portal, /v1 stubbed.
 */
const track = vi.hoisted(() => vi.fn());
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../analytics/portalAnalytics')>()), trackDefaultProfileChosen: track }));

const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });
const shop = profile({ id: ORG_B, name: 'Rana Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });

function account(user: { defaultProfileId?: string | null; personalHidden?: boolean } = {}, profiles = [personal, shop]): Me {
  const base = me(profiles);
  return { ...base, user: { ...base.user, defaultProfileId: null, personalHidden: false, ...user } };
}

const QUESTION = 'Logging starts in';
const patchRoutes = (stored: { id: string | null }) => ({
  'PATCH /v1/me': (req: { body: unknown }) => {
    stored.id = (req.body as { defaultProfileId: string }).defaultProfileId;
    return ok({ defaultProfileId: stored.id, personalHidden: false });
  },
});

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('the first entry asks where logging starts', () => {
  it('asks on a new expense, saves the pick with the event, and opens the entry on that profile', async () => {
    const stored = { id: null as string | null };
    const api = stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account({ defaultProfileId: stored.id })), ...patchRoutes(stored) });
    const { user, router } = renderPortal(`/p/${ORG_A}/expenses?newExpense=1`);
    const group = await screen.findByRole('radiogroup', { name: QUESTION });
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['Rana Studio', 'Personal']);
    await user.click(within(group).getByRole('radio', { name: 'Rana Studio' }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}/expenses?newExpense=1`));
    expect(api.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ defaultProfileId: ORG_B });
    expect(track).toHaveBeenCalledWith('business', 'first_entry');
    expect(track).toHaveBeenCalledTimes(1);
    expect(screen.queryByRole('radiogroup', { name: QUESTION })).not.toBeInTheDocument();
  });

  it('asks on a new income too, and picking the open profile stays on it', async () => {
    const stored = { id: null as string | null };
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account()), ...patchRoutes(stored) });
    const { user, router } = renderPortal(`/p/${ORG_A}/owed?newIncome=received`);
    await user.click(await screen.findByRole('radio', { name: 'Personal' }));
    await waitFor(() => expect(track).toHaveBeenCalledWith('personal', 'first_entry'));
    expect(locationOf(router)).toContain(`/p/${ORG_A}/owed`);
    expect(locationOf(router)).toContain('newIncome=received');
  });

  it('Not now closes it without saving; the entry stays', async () => {
    const api = stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account()) });
    const { user, router } = renderPortal(`/p/${ORG_A}/expenses?newExpense=1`);
    await screen.findByRole('radiogroup', { name: QUESTION });
    await user.click(screen.getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('radiogroup', { name: QUESTION })).not.toBeInTheDocument());
    expect(api.calls.some((c) => c.method === 'PATCH')).toBe(false);
    expect(track).not.toHaveBeenCalled();
    expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?newExpense=1`);
  });

  it('a refused save says so, keeps the question open and sends no event', async () => {
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account()), 'PATCH /v1/me': () => fail(422, 'VALIDATION_FAILED') });
    const { user } = renderPortal(`/p/${ORG_A}/expenses?newExpense=1`);
    await user.click(await screen.findByRole('radio', { name: 'Rana Studio' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    expect(screen.getByRole('radiogroup', { name: QUESTION })).toBeInTheDocument();
    expect(track).not.toHaveBeenCalled();
  });

  it('never asks once a default exists, with one shown profile, or off an entry', async () => {
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account({ defaultProfileId: ORG_B })) });
    const first = renderPortal(`/p/${ORG_A}/expenses?newExpense=1`);
    await waitFor(() => expect(locationOf(first.router)).toContain('/expenses'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('radiogroup', { name: QUESTION })).not.toBeInTheDocument();
    first.unmount();

    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account({ personalHidden: true })) });
    const hidden = renderPortal(`/p/${ORG_B}/expenses?newExpense=1`);
    await waitFor(() => expect(locationOf(hidden.router)).toContain('/expenses'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('radiogroup', { name: QUESTION })).not.toBeInTheDocument();
    hidden.unmount();

    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account()) });
    const plain = renderPortal(`/p/${ORG_A}/expenses`);
    await waitFor(() => expect(locationOf(plain.router)).toContain('/expenses'));
    await new Promise((r) => setTimeout(r, 50));
    expect(screen.queryByRole('radiogroup', { name: QUESTION })).not.toBeInTheDocument();
  });
});
