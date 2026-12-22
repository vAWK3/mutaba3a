import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ApiError, type HostedProfile, type Me } from '../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { useLostAccess } from '../../session/lostAccess';

const track = vi.hoisted(() => vi.fn());
vi.mock('../../analytics/portalAnalytics', async (importOriginal) => ({ ...(await importOriginal<object>()), trackPortal: track }));

/**
 * BAR-69 (ux.md §3.2, moments.md): the profile sheet lists TEAM businesses the person has no MTB3A role in, greyed and
 * never opened; removed while a business is open, one full screen says so with Switch profile.
 */
const biz = profile({ id: ORG_A, name: 'Hadi Carpentry', owned: false, type: 'BUSINESS', isPersonalDefault: false, writerOfRecord: null });
const personal = profile({ id: ORG_B, name: 'Home', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  useLostAccess.getState().reset();
});

function portal(path: string, account: () => Me) {
  stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account()), 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
  return renderPortal(path);
}

describe('no-access businesses in the profile sheet (BAR-69 AC6)', () => {
  it('lists them greyed with "No access in MTB3A", and a tap opens nothing', async () => {
    const account = { ...me([biz, personal]), teamNoAccess: [{ id: 'zeituna', name: 'Zeituna Restaurant' }] } as Me;
    const { user, router } = portal(`/p/${ORG_A}/expenses?profiles=1`, () => account);
    const dialog = await screen.findByRole('dialog', { name: 'Profiles' });
    const row = within(dialog).getByRole('button', { name: /Zeituna Restaurant/ });
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveTextContent('No access in MTB3A');
    expect(row).not.toHaveAttribute('data-profile-row');
    const before = locationOf(router);
    await user.click(row);
    expect(locationOf(router)).toBe(before);
  });

  it('shows nothing extra without teamNoAccess', async () => {
    portal(`/p/${ORG_A}/expenses?profiles=1`, () => me([biz, personal]));
    const dialog = await screen.findByRole('dialog', { name: 'Profiles' });
    expect(within(dialog).queryByText('No access in MTB3A')).toBeNull();
  });
});

describe('removed while the business is open (BAR-69 AC7)', () => {
  it('a refused request shows one full screen with Switch profile, which opens the sheet on Personal', async () => {
    let profiles: HostedProfile[] = [biz, personal];
    const { user, router, queryClient } = portal(`/p/${ORG_A}/expenses`, () => me(profiles));
    await screen.findByRole('button', { name: /^Profile:/ });
    // A read the server refuses because the person left the team meanwhile: the portal re-reads /v1/me.
    profiles = [personal];
    await queryClient
      .fetchQuery({ queryKey: ['p', ORG_A, 'gone'], queryFn: () => Promise.reject(new ApiError(404, 'NOT_FOUND', 'gone', { reason: 'PROFILE_NOT_FOUND' })) })
      .catch(() => undefined);
    const takeover = (await screen.findByText("You're no longer on Hadi Carpentry's team")).closest('.hp-removed-team') as HTMLElement;
    expect(takeover).toHaveAttribute('role', 'alert');
    expect(takeover.querySelector('[data-scene="share-ended"]')).not.toBeNull();
    const action = within(takeover).getByRole('button', { name: 'Switch profile' });
    await waitFor(() => expect(action).toHaveFocus());
    expect(track).toHaveBeenCalledWith('team_access_lost', { trigger: 'refused' });
    await user.click(action);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}?profiles=1`));
    expect(await screen.findByRole('dialog', { name: 'Profiles' })).toBeInTheDocument();
  });

  it('a deep link to a business never open here still gets the plain unavailable screen', async () => {
    portal(`/p/${ORG_A}/expenses`, () => me([personal]));
    expect(await screen.findByText("This profile isn't available")).toBeInTheDocument();
    expect(document.querySelector('.hp-removed-team')).toBeNull();
  });
});
