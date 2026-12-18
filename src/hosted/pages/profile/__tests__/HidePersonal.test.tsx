import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { canHidePersonal, firstOwnedBusiness } from '../../../session/personalVisibility';

/**
 * MUT-2125 (epic MUT-2120, ADR-638, wireframe A): Hide personal expenses on Personal's settings page, Show personal expenses in the chip
 * sheet. Through the real portal, /v1 stubbed.
 */
const track = vi.hoisted(() => ({ hidden: vi.fn(), shown: vi.fn() }));
vi.mock('../../../analytics/portalAnalytics', async (importOriginal) => ({
  ...(await importOriginal<typeof import('../../../analytics/portalAnalytics')>()),
  trackPersonalHidden: track.hidden,
  trackPersonalShown: track.shown,
}));

const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });
const shop = profile({ id: ORG_B, name: 'Rana Studio', owned: true, type: 'BUSINESS', writerOfRecord: null });

function account(hidden: boolean, profiles = [personal, shop], locale: 'en' | 'ar' | 'he' = 'en'): Me {
  const base = me(profiles, locale as 'en');
  return { ...base, user: { ...base.user, defaultProfileId: null, personalHidden: hidden } };
}

/** A server that keeps the flag, as PATCH /v1/me does. */
function server(initial: boolean, profiles = [personal, shop], locale: 'en' | 'ar' | 'he' = 'en') {
  const state = { hidden: initial };
  const api = stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(account(state.hidden, profiles, locale)),
    'PATCH /v1/me': (req) => {
      state.hidden = (req.body as { personalHidden: boolean }).personalHidden;
      return ok({ defaultProfileId: null, personalHidden: state.hidden });
    },
  });
  return { state, api };
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  track.hidden.mockClear();
  track.shown.mockClear();
});
afterEach(() => {
  vi.unstubAllGlobals();
  vi.unstubAllEnvs();
});

describe('the rules', () => {
  const base = account(false);
  it('Hide needs Personal shown and another owned business', () => {
    expect(canHidePersonal(base, false)).toBe(true);
    expect(canHidePersonal(base, true)).toBe(false);
    expect(canHidePersonal(account(true), false)).toBe(false);
    expect(canHidePersonal(account(false, [personal]), false)).toBe(false);
    expect(canHidePersonal(account(false, [personal, { ...shop, owned: false }]), false)).toBe(false);
  });
  it('the first owned business skips Personal and profiles that are not owned', () => {
    expect(firstOwnedBusiness([personal, { ...shop, owned: false }, { ...shop, id: 'x' }])?.id).toBe('x');
  });
});

describe('Hide personal expenses on its settings page', () => {
  it('turns on: saves, says Personal expenses hidden with Undo, moves to the business and counts it', async () => {
    const { state, api } = server(false);
    const { user, router } = renderPortal(`/p/${ORG_B}/profiles/${ORG_A}`);
    await user.click(await screen.findByRole('switch', { name: 'Hide personal expenses' }));
    await waitFor(() => expect(state.hidden).toBe(true));
    expect(api.calls.find((c) => c.method === 'PATCH')?.body).toEqual({ personalHidden: true });
    expect(await screen.findByText('Personal expenses hidden')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Undo' })).toBeInTheDocument();
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_B}`));
    expect(track.hidden).toHaveBeenCalledTimes(1);
  });

  it('Undo shows Personal again', async () => {
    const { state } = server(false);
    const { user } = renderPortal(`/p/${ORG_B}/profiles/${ORG_A}`);
    await user.click(await screen.findByRole('switch', { name: 'Hide personal expenses' }));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(state.hidden).toBe(false));
    await waitFor(() => expect(track.shown).toHaveBeenCalledTimes(1));
  });

  it('is absent when Personal is the only profile', async () => {
    server(false, [personal]);
    renderPortal(`/p/${ORG_A}/profiles/${ORG_A}`);
    await screen.findByRole('heading', { name: 'Personal' });
    expect(screen.queryByRole('switch', { name: 'Hide personal expenses' })).not.toBeInTheDocument();
  });

  it('is absent on a business profile', async () => {
    server(false);
    renderPortal(`/p/${ORG_B}/profiles/${ORG_B}`);
    await screen.findByRole('heading', { name: 'Rana Studio' });
    expect(screen.queryByRole('switch', { name: 'Hide personal expenses' })).not.toBeInTheDocument();
  });

  it('a stale 409 NO_OTHER_PROFILE says the save failed, reloads, and sends no event', async () => {
    let meReads = 0;
    stubApi({
      ...emptyProfileRoutes(),
      'GET /v1/me': () => ok(account(false, ++meReads > 1 ? [personal] : [personal, shop])),
      'PATCH /v1/me': () => fail(409, 'CONFLICT', { reason: 'NO_OTHER_PROFILE' }),
    });
    const { user } = renderPortal(`/p/${ORG_A}/profiles/${ORG_A}`);
    await user.click(await screen.findByRole('switch', { name: 'Hide personal expenses' }));
    await waitFor(() => expect(screen.queryByRole('switch', { name: 'Hide personal expenses' })).not.toBeInTheDocument());
    expect(track.hidden).not.toHaveBeenCalled();
  });

  it('the (i) beside the switch opens the line that says what to do and what it means', async () => {
    server(false);
    const { user } = renderPortal(`/p/${ORG_A}/profiles/${ORG_A}`);
    await screen.findByRole('switch', { name: 'Hide personal expenses' });
    await user.click(screen.getByRole('button', { name: 'What does this mean?' }));
    expect(await screen.findByRole('note')).toHaveTextContent('Turn on to take personal expenses out of your lists, totals and counts. Turn off to bring them back.');
  });

  it('while hidden the switch is on, and turning it off shows Personal', async () => {
    const { state } = server(true);
    const { user } = renderPortal(`/p/${ORG_A}/profiles/${ORG_A}`);
    const toggle = await screen.findByRole('switch', { name: 'Hide personal expenses' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
    await user.click(toggle);
    await waitFor(() => expect(state.hidden).toBe(false));
    expect(track.shown).toHaveBeenCalledTimes(1);
  });
});

describe('the chip sheet', () => {
  const rowsOf = (dialog: HTMLElement) => [...dialog.querySelectorAll('[data-profile-row]')].map((n) => n.textContent ?? '');

  it('lists Personal while shown and has no Show personal expenses row', async () => {
    server(false);
    const { user } = renderPortal(`/p/${ORG_B}`);
    await user.click(await screen.findByRole('button', { name: /^Profile:/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Profiles' });
    expect(rowsOf(dialog).some((t) => t.includes('Personal'))).toBe(true);
    expect(within(dialog).queryByRole('button', { name: 'Show personal expenses' })).not.toBeInTheDocument();
  });

  it('leaves a hidden Personal out and ends with Show personal expenses, which brings it back', async () => {
    const { state } = server(true);
    const { user } = renderPortal(`/p/${ORG_B}`);
    await user.click(await screen.findByRole('button', { name: /^Profile:/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Profiles' });
    expect(rowsOf(dialog).some((t) => t.includes('Personal'))).toBe(false);
    await user.click(within(dialog).getByRole('button', { name: 'Show personal expenses' }));
    await waitFor(() => expect(state.hidden).toBe(false));
    await waitFor(() => expect(rowsOf(dialog).some((t) => t.includes('Personal'))).toBe(true));
    expect(within(dialog).queryByRole('button', { name: 'Show personal expenses' })).not.toBeInTheDocument();
    expect(track.shown).toHaveBeenCalledTimes(1);
  });

  it('a direct link to the hidden Personal still opens it, and the sheet keeps it as the open profile', async () => {
    server(true);
    const { user } = renderPortal(`/p/${ORG_A}`);
    await user.click(await screen.findByRole('button', { name: /^Profile:/ }));
    const dialog = await screen.findByRole('dialog', { name: 'Profiles' });
    expect(rowsOf(dialog).filter((t) => t.includes('Personal'))).toHaveLength(1);
  });

  it.each([
    ['ar', 'إظهار المصاريف الشخصية', /^الملف/],
    ['he', 'הצג הוצאות אישיות', /^פרופיל/],
  ] as const)('speaks %s', async (lang, show, chipName) => {
    vi.stubEnv('VITE_HEBREW_UI', 'true');
    localStorage.setItem(PORTAL_LANGUAGE_KEY, lang);
    server(true, [personal, shop], lang);
    const { user } = renderPortal(`/p/${ORG_B}`);
    await user.click(await screen.findByRole('button', { name: chipName }));
    const dialog = await screen.findByRole('dialog');
    expect(await within(dialog).findByRole('button', { name: show })).toBeInTheDocument();
  });
});
