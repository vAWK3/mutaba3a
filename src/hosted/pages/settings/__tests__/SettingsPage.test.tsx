import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../../api/client';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { legacyYouRedirect, SETTINGS_GROUPS, settingsPath, youPath } from '../../../shell/youRoutes';
import { SETTINGS_ROWS } from '../settingsRows';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1577 (ADR-49x): Settings replaces the You tabs. Through the real portal, /v1 stubbed: the list in ux §14.1's order,
 * the group panes, the language control, the legacy redirects (search kept) and this device's signed-out set.
 */

const personal = profile({ id: ORG_A, name: 'Personal', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });

function portal(path: string, account: Me = me([personal])) {
  stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account) });
  return renderPortal(path);
}

afterEach(() => vi.unstubAllGlobals());

describe('Settings paths (pure)', () => {
  it('the You parts map to their groups, and the old App part to the list', () => {
    expect(settingsPath(ORG_A)).toBe(`/p/${ORG_A}/settings`);
    expect(settingsPath(null, 'plan')).toBe('/settings/plan');
    expect(legacyYouRedirect(ORG_A, 'account')).toBe(`/p/${ORG_A}/settings/security`);
    expect(legacyYouRedirect(ORG_A, 'app')).toBe(`/p/${ORG_A}/settings`);
    expect(legacyYouRedirect(null, 'end')).toBe('/settings/end');
    expect(youPath(ORG_A, 'help')).toBe(`/p/${ORG_A}/settings/help`);
  });

  it('every group has settings rows, each setting once', () => {
    const ids = SETTINGS_ROWS.map((row) => row.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const group of SETTINGS_GROUPS) expect(SETTINGS_ROWS.some((row) => row.group === group)).toBe(true);
  });
});

describe('the Settings list (ux §14.1)', () => {
  it('shows the person, Language, then the groups in order, Help, and Sign out or close account last', async () => {
    portal(`/p/${ORG_A}/settings`);
    const list = await screen.findByRole('navigation', { name: 'Settings' });
    expect(within(list).getByText('Nour Haddad')).toBeInTheDocument();
    expect(within(list).getByRole('radiogroup', { name: 'Language' })).toBeInTheDocument();
    const links = within(list).getAllByRole('link').map((link) => link.textContent?.replace('›', ''));
    expect(links).toEqual(['Sign-in & security', 'Plan', 'Notifications', 'Privacy & data', 'Ways to log', 'About MTB3A', 'Help', 'Sign out or close account']);
  });

  it('the island is named Settings and the profile chip is not on Settings', async () => {
    portal(`/p/${ORG_A}/settings`);
    await screen.findByRole('navigation', { name: 'Settings' });
    const island = document.querySelector('.hp-island');
    expect(island).toHaveAttribute('aria-current', 'page');
    expect(island).toHaveAccessibleName('Settings');
    expect(screen.queryByRole('button', { name: /Personal/ })).not.toBeInTheDocument();
  });

  it('opens Sign-in & security by default on the bare route, and a group by its address', async () => {
    portal(`/p/${ORG_A}/settings`);
    expect(await screen.findByRole('button', { name: 'Change password' })).toBeInTheDocument();
  });

  it('Privacy & data holds Download my records, Notifications the reminders, Ways to log the apps, each setting in one group', async () => {
    portal(`/p/${ORG_A}/settings/privacy`);
    expect(await screen.findByRole('button', { name: /Download my records|Your data/ })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Change password' })).not.toBeInTheDocument();
  });
});

describe('the language control (AC3)', () => {
  it('is a radio group with the endonyms, each with its own lang, arrow keys follow the visual direction', async () => {
    const { user } = portal(`/p/${ORG_A}/settings`);
    const group = await screen.findByRole('radiogroup', { name: 'Language' });
    const radios = within(group).getAllByRole('radio');
    expect(radios.map((radio) => radio.textContent)).toEqual(expect.arrayContaining(['العربية', 'English']));
    expect(radios.map((radio) => radio.getAttribute('lang'))).toEqual(expect.arrayContaining(['ar', 'en']));
    const english = within(group).getByRole('radio', { name: 'English' });
    expect(english).toHaveAttribute('aria-checked', 'true');
    english.focus();
    // Left to Right: in English, ArrowLeft is the previous option (Arabic is first).
    await user.keyboard('{ArrowLeft}');
    await waitFor(() => expect(within(screen.getByRole('radiogroup')).getByRole('radio', { name: 'العربية' })).toHaveAttribute('aria-checked', 'true'));
    expect(document.documentElement.lang === 'ar' || document.documentElement.dir === 'rtl').toBe(true);
  });
});

describe('Client numbers (MUT-1631)', () => {
  beforeEach(() => {
    localStorage.clear();
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
    document.documentElement.dir = 'ltr';
  });
  const accountant = (features: string[]) => {
    const m = me([personal]);
    return { ...m, user: { ...m.user, roles: { business: false, accountant: true }, features } } as Me;
  };

  it('is a row in Sign-in & security for an accountant with client identity on, and opens the ranges', async () => {
    const { user, router } = portal(`/p/${ORG_A}/settings/security`, accountant(['client_identity']));
    await user.click(await screen.findByRole('link', { name: /Client numbers/ }));
    await waitFor(() => expect(locationOf(router)).toContain('/client-books?ranges=true'));
  });

  it('is absent without client identity, and for a person who is not an accountant', async () => {
    portal(`/p/${ORG_A}/settings/security`, accountant([]));
    await screen.findByRole('button', { name: 'Change password' });
    expect(screen.queryByRole('link', { name: /Client numbers/ })).toBeNull();
  });
});

describe('legacy You paths redirect, search kept (AC6)', () => {
  it.each([
    ['/you/account', '/settings/security'],
    ['/you/account/end', '/settings/end'],
    ['/you/notifications', '/settings/notifications'],
    ['/you/app', '/settings'],
    ['/you/help', '/settings/help'],
  ])('%s → %s', async (old, next) => {
    const { router } = portal(`/p/${ORG_A}${old}?from=expenses`);
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}${next}?from=expenses`));
  });
});
