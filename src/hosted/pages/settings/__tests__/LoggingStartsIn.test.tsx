import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { LAST_PROFILE_KEY } from '../../../session/landingProfile';

/**
 * MUT-2124 (epic MUT-2120, ADR-638): Settings › Ways to log › Logging starts in, and where `/` opens. Through the real
 * portal, /v1 stubbed: the radio list of the shown profiles, the save, the event, and the landing order.
 */
const track = vi.hoisted(() => vi.fn());
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()), trackDefaultProfileChosen: track }));

const ORG_C = '33333333-3333-4333-8333-333333333333';
const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });
const shop = profile({ id: ORG_B, name: 'Rana Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });
const atelier = profile({ id: ORG_C, name: 'Atelier Noor', owned: true, type: 'BUSINESS', writerOfRecord: null });

function account(user: { defaultProfileId?: string | null; personalHidden?: boolean } = {}, profiles = [personal, shop, atelier]): Me {
  const base = me(profiles);
  return { ...base, user: { ...base.user, defaultProfileId: null, personalHidden: false, ...user } };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('Logging starts in (Settings › Ways to log)', () => {
  it('lists the shown profiles, marks the default, and saves a pick with the event (kind only)', async () => {
    let stored: string | null = ORG_B;
    const api = stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => ok(account({ defaultProfileId: stored })),
      'PATCH /v1/me': (req) => {
        stored = (req.body as { defaultProfileId: string }).defaultProfileId;
        return ok({ defaultProfileId: stored, personalHidden: false });
      },
    });
    const { user } = renderPortal(`/p/${ORG_A}/settings/ways`);
    const group = await screen.findByRole('radiogroup', { name: 'Logging starts in' });
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['Personal', 'Rana Studio', 'Atelier Noor']);
    expect(within(group).getByRole('radio', { name: 'Rana Studio' })).toBeChecked();
    await user.click(within(group).getByRole('radio', { name: 'Atelier Noor' }));
    await waitFor(() => expect(track).toHaveBeenCalledWith('business', 'settings'));
    expect(api.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ defaultProfileId: ORG_C });
    expect(track).toHaveBeenCalledTimes(1);
  });

  it('counts Personal as kind personal', async () => {
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account()), 'PATCH /v1/me': () => ok({ defaultProfileId: ORG_A, personalHidden: false }) });
    const { user } = renderPortal(`/p/${ORG_A}/settings/ways`);
    await user.click(await screen.findByRole('radio', { name: 'Personal' }));
    await waitFor(() => expect(track).toHaveBeenCalledWith('personal', 'settings'));
  });

  it('leaves a hidden Personal out of the list', async () => {
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account({ personalHidden: true })) });
    renderPortal(`/p/${ORG_B}/settings/ways`);
    const group = await screen.findByRole('radiogroup', { name: 'Logging starts in' });
    expect(within(group).getAllByRole('radio').map((r) => r.closest('label')?.textContent)).toEqual(['Rana Studio', 'Atelier Noor']);
  });

  it('is absent with a single profile', async () => {
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account({}, [personal])) });
    renderPortal(`/p/${ORG_A}/settings/ways`);
    await screen.findByRole('heading', { name: /Ways to log/ }).catch(() => undefined);
    await waitFor(() => expect(screen.queryByRole('radiogroup', { name: 'Logging starts in' })).not.toBeInTheDocument());
  });

  it('a refused save says so and keeps the server’s choice, with no event', async () => {
    stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account({ defaultProfileId: ORG_B })), 'PATCH /v1/me': () => fail(422, 'VALIDATION_FAILED') });
    const { user } = renderPortal(`/p/${ORG_A}/settings/ways`);
    await user.click(await screen.findByRole('radio', { name: 'Atelier Noor' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument();
    expect(screen.getByRole('radio', { name: 'Rana Studio' })).toBeChecked();
    expect(track).not.toHaveBeenCalled();
  });
});

describe('/ opens the landing profile (ADR-638)', () => {
  const routes = (user: Parameters<typeof account>[0]) => stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account(user)) });

  it('the default first', async () => {
    routes({ defaultProfileId: ORG_C });
    const { router } = renderPortal('/');
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_C}`));
  });

  it('no default: the profile opened last in this browser', async () => {
    const ownerId = account().user.id;
    localStorage.setItem(LAST_PROFILE_KEY, JSON.stringify({ owner: ownerId, id: ORG_C }));
    routes({});
    const { router } = renderPortal('/');
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_C}`));
  });

  it('nothing chosen or remembered: the first owned business, not Personal', async () => {
    routes({});
    const { router } = renderPortal('/');
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}`));
  });

  it('opening a profile remembers it for next time', async () => {
    routes({});
    renderPortal(`/p/${ORG_C}`);
    await waitFor(() => expect(JSON.parse(localStorage.getItem(LAST_PROFILE_KEY) ?? '{}')).toEqual({ owner: account().user.id, id: ORG_C }));
  });

  it('/capture follows the same order', async () => {
    routes({ defaultProfileId: ORG_C });
    const { router } = renderPortal('/capture');
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_C}/expenses?newExpense=true`));
  });
});
