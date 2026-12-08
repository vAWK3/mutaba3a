import { describe, it, expect, afterEach, beforeEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile } from '../../api/client';
import { changedFields } from '../../data/profileRules';
import { parseTermDays, termChips, termDaysOf } from '../../data/billRules';

/** MUT-1420 (AC6): "Bills due after N days", the profile's own setting (billTermDays, MUT-1468). */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const STUDIO = 'd1111111-1111-4111-8111-111111111111';
const studio = { ...profile({ id: STUDIO, name: 'Khatib Law', writerOfRecord: null, owned: true, type: 'BUSINESS', version: 1 }), billTermDays: 30 } as HostedProfile;

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([studio])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok([]),
    'GET /v1/expenses': () => ok({ items: [], nextCursor: null }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the due days (MUT-1420)', () => {
  it('chips follow the setting: on the bill date, N, and 60 (90 once N reaches 60)', () => {
    expect(termChips(30)).toEqual([0, 30, 60]);
    expect(termChips(45)).toEqual([0, 45, 60]);
    expect(termChips(60)).toEqual([0, 60, 90]);
    expect(termChips(0)).toEqual([0, 60]);
    expect(termDaysOf({ billTermDays: 45 })).toBe(45);
    expect(termDaysOf({})).toBe(30);
  });

  it('reads whole days from 0 to 365 only', () => {
    expect(parseTermDays('45')).toBe(45);
    expect(parseTermDays(' 0 ')).toBe(0);
    expect(parseTermDays('365')).toBe(365);
    for (const bad of ['', '-1', '366', '4.5', 'x', '1000']) expect(parseTermDays(bad)).toBeNull();
  });

  it('sends billTermDays only when it changed', () => {
    const base = { name: 'Khatib Law', defaultCurrency: 'ILS' as const, type: 'BUSINESS' as const };
    expect(changedFields(studio, { ...base, billTermDays: '30' })).toEqual({});
    expect(changedFields(studio, { ...base, billTermDays: '45' })).toEqual({ billTermDays: 45 });
    expect(changedFields(studio, { ...base, billTermDays: '999' })).toEqual({});
    expect(changedFields(studio, base)).toEqual({});
  });

  it('is saved from the profile pane and counted as bill_term_days_changed', async () => {
    const { user, api } = portal(`/p/${STUDIO}?editProfile=${STUDIO}`, {
      [`PATCH /v1/profiles/${STUDIO}`]: () => ok({ profile: { ...studio, billTermDays: 45, version: 2 }, typeChange: null }),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Khatib Law' });
    const field = within(dialog).getByLabelText('Bills due after (days)');
    expect(field).toHaveValue('30');
    await user.clear(field);
    await user.type(field, '45');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(api.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ billTermDays: 45 });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('bill_term_days_changed', { days: 45 }));
  });

  it('says the range at the field and sends nothing for 400', async () => {
    const { user, api } = portal(`/p/${STUDIO}?editProfile=${STUDIO}`);
    const dialog = await screen.findByRole('dialog', { name: 'Khatib Law' });
    const field = within(dialog).getByLabelText('Bills due after (days)');
    await user.clear(field);
    await user.type(field, '400');
    await user.click(within(dialog).getByRole('button', { name: 'Save' }));
    expect(await within(dialog).findByText('0 to 365')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.method === 'PATCH')).toHaveLength(0);
  });
});
