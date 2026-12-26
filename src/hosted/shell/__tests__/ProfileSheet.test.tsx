import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/**
 * MUT-1389 (Model 2 "two handles"): the profile chip and its sheet. The chip is a button that names the open profile and
 * opens a dialog; the sheet lists every profile with exactly one mark and a gear on each other profile, then the open
 * profile's settings and New profile (MUT-1658). Switching keeps the section (switchTarget has its own unit tests).
 */

const ORG_C = 'cccccccc-cccc-4ccc-8ccc-cccccccccccc';
const yours = profile({ id: ORG_A, name: 'Nour Studio', owned: true, type: 'BUSINESS', isPersonalDefault: false, writerOfRecord: null });
const personal = profile({ id: ORG_B, name: 'Home', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });
const shared = profile({ id: ORG_C, name: 'Sader & Haddad', owned: true, type: 'BUSINESS', isPersonalDefault: false, writerOfRecord: null, owners: [{ userId: '99999999-9999-4999-8999-999999999999', name: 'Nour', email: 'n@x.ps' }, { userId: 'other', name: 'Basel', email: 'b@x.ps' }] });
const member = profile({ id: 'dddddddd-dddd-4ddd-8ddd-dddddddddddd', name: 'Haddad & Partners', owned: false, writerOfRecord: null });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

function portal(path: string, account: Me = me([yours, personal, shared, member])) {
  stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(account), 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
  return renderPortal(path);
}

const chip = () => screen.findByRole('button', { name: /^Profile:/ });
const sheet = () => screen.findByRole('dialog', { name: 'Profiles' });
/** A profile's switch row (not its gear). */
const profileRow = (dialog: HTMLElement, name: string) => {
  const row = [...dialog.querySelectorAll<HTMLElement>('[data-profile-row]')].find((node) => node.textContent?.includes(name));
  if (!row) throw new Error(`no row for ${name}`);
  return row;
};

describe('the profile chip', () => {
  it('names the open profile, is a dialog button, and opens the sheet in one tap with ?profiles=1', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    const button = await chip();
    expect(button).toHaveTextContent('Nour Studio');
    expect(button).toHaveAttribute('aria-haspopup', 'dialog');
    expect(button).toHaveAttribute('aria-expanded', 'false');
    await user.click(button);
    expect(await sheet()).toBeInTheDocument();
    expect(button).toHaveAttribute('aria-expanded', 'true');
    expect(locationOf(router)).toContain('profiles=1');
  });

  it('closes on a second press of the chip, on Escape (focus back on the chip) and on a tap outside', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    const button = await chip();
    await user.click(button);
    await sheet();
    await user.click(button);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Profiles' })).not.toBeInTheDocument());

    await user.click(button);
    await sheet();
    await user.keyboard('{Escape}');
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Profiles' })).not.toBeInTheDocument());
    expect(button).toHaveFocus();

    await user.click(button);
    const open = await sheet();
    await user.click(open.parentElement!.querySelector('.hp-sheet-scrim') as HTMLElement);
    await waitFor(() => expect(screen.queryByRole('dialog', { name: 'Profiles' })).not.toBeInTheDocument());
    expect(button).toHaveFocus();
  });

  it('reads All profiles on the Glance, which spans profiles', async () => {
    portal(`/reports?back=${encodeURIComponent(`/p/${ORG_A}/expenses`)}`);
    expect(await screen.findByRole('button', { name: 'Profile: All profiles' })).toBeInTheDocument();
  });

  it('is hidden on the You pages and on a profile-less page', async () => {
    portal(`/p/${ORG_A}/you/account`);
    await screen.findByText('Nour Haddad');
    expect(screen.queryByRole('button', { name: /^Profile:/ })).not.toBeInTheDocument();
  });
});

describe('the sheet', () => {
  it('lists each profile with exactly one mark: Yours, Personal, Co-owned, Member; the open one is ticked (AC2)', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await chip());
    const dialog = await sheet();
    const marks: Record<string, string> = { 'Nour Studio': 'Yours', Home: 'Personal', 'Sader & Haddad': 'Co-owned', 'Haddad & Partners': 'Member' };
    for (const [name, mark] of Object.entries(marks)) {
      const row = profileRow(dialog, name);
      expect(row).toHaveTextContent(mark);
      expect(row.querySelectorAll('.hp-profile-mark')).toHaveLength(1);
    }
    expect(profileRow(dialog, 'Nour Studio')).toHaveAttribute('aria-current', 'true');
    expect(profileRow(dialog, 'Home')).not.toHaveAttribute('aria-current');
  });

  it('shows a firm invitation as an Invited row that reopens the invitation', async () => {
    const account = { ...me([yours, personal]), invitations: [{ id: 'inv-1', firmName: 'Studio Firm' }] } as unknown as Me;
    const { user, router } = portal(`/p/${ORG_A}/expenses`, account);
    await user.click(await chip());
    const row = within(await sheet()).getByRole('button', { name: /Studio Firm/ });
    expect(row).toHaveTextContent('Invited');
    await user.click(row);
    await waitFor(() => expect(locationOf(router)).toContain('/firm-invite'));
  });

  it.each([
    ['expenses', 'Sader & Haddad', `/p/${ORG_C}/expenses`],
    ['clients/c-1', 'Sader & Haddad', `/p/${ORG_C}/clients`],
    // MUT-2617: whoever owns a business that can be co-owned has the Team page, so it is kept there.
    ['firm', 'Sader & Haddad', `/p/${ORG_C}/firm`],
    ['firm', 'Home', `/p/${ORG_B}`],
  ])('switching from %s to %s keeps the section, falls back to the list, or to home (AC3)', async (from, target, to) => {
    const { user, router } = portal(`/p/${ORG_A}/${from}`);
    await user.click(await chip());
    await user.click(profileRow(await sheet(), target));
    await waitFor(() => expect(locationOf(router)).toBe(to));
    expect(screen.queryByRole('dialog', { name: 'Profiles' })).not.toBeInTheDocument();
  });

  it('moves focus in, walks the profiles with the arrow keys, and keeps Tab inside the sheet (AC8)', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await chip());
    const dialog = await sheet();
    await waitFor(() => expect(profileRow(dialog, 'Nour Studio')).toHaveFocus());
    await user.keyboard('{ArrowDown}');
    expect(profileRow(dialog, 'Home')).toHaveFocus();
    await user.keyboard('{ArrowUp}{ArrowUp}');
    expect(profileRow(dialog, 'Haddad & Partners')).toHaveFocus();
    for (let i = 0; i < 40; i += 1) await user.tab();
    expect(dialog.contains(document.activeElement)).toBe(true);
  });

  it('opens New profile by URL, closing the sheet', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await chip());
    await user.click(within(await sheet()).getByRole('button', { name: /New profile/ }));
    await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?newProfile=true`));
    expect(screen.queryByRole('dialog', { name: 'Profiles' })).not.toBeInTheDocument();
  });

  it('says why New profile does nothing at the cap, and opens nothing', async () => {
    const full = { ...me([yours, personal]), limits: { ownedProfiles: 6, maxOwnedProfiles: 6 } };
    const { user, router } = portal(`/p/${ORG_A}/expenses`, full);
    await user.click(await chip());
    const row = within(await sheet()).getByRole('button', { name: /New profile/ });
    expect(row).toHaveAttribute('aria-disabled', 'true');
    expect(row).toHaveTextContent('6 of 6');
    await user.click(row);
    expect(locationOf(router)).not.toContain('newProfile');
  });

  it('holds, after the profiles, the open profile’s settings and New profile; no This profile section and no Manage profiles (AC1)', async () => {
    const { user } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await chip());
    const dialog = await sheet();
    const labels = [...dialog.querySelectorAll('.hp-you-box')].flatMap((box) => [...box.querySelectorAll(':scope > .hp-you-row')].map((row) => row.textContent));
    expect(labels.slice(-2)).toEqual(['Nour Studio settings', '+ New profile']);
    expect(within(dialog).queryByText('This profile')).not.toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Manage profiles' })).not.toBeInTheDocument();
  });

  it('the door opens the open profile’s settings page; the sheet fades, focus lands on the page heading (AC1, AC3)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await chip());
    await user.click(within(await sheet()).getByRole('button', { name: 'Nour Studio settings' }));
    await waitFor(() => expect(locationOf(router)).toContain(`/p/${ORG_A}/profiles/${ORG_A}`), { timeout: 2000 });
    expect(locationOf(router)).toContain('entry=chip');
    expect(await screen.findByRole('heading', { level: 1, name: 'Nour Studio' })).toHaveFocus();
    expect(screen.queryByRole('dialog', { name: 'Profiles' })).not.toBeInTheDocument();
  });

  it('a gear on each other profile opens that profile’s page without switching the open one; the open row has none (AC2)', async () => {
    const { user, router } = portal(`/p/${ORG_A}/expenses`);
    await user.click(await chip());
    const dialog = await sheet();
    expect(within(dialog).queryByRole('button', { name: 'Nour Studio settings' })).toBeInTheDocument();
    expect(profileRow(dialog, 'Nour Studio').parentElement).not.toHaveClass('hp-profile-row-gear');
    await user.click(within(dialog).getByRole('button', { name: 'Sader & Haddad settings' }));
    await waitFor(() => expect(locationOf(router)).toContain(`/p/${ORG_A}/profiles/${ORG_C}`), { timeout: 2000 });
    expect(locationOf(router)).toContain('entry=gear');
    expect(await screen.findByRole('heading', { level: 1, name: 'Sader & Haddad' })).toHaveFocus();
  });

  it('`?manageProfiles=true` opens the sheet (AC4)', async () => {
    const { router } = portal(`/p/${ORG_A}/expenses?manageProfiles=true`);
    expect(await sheet()).toBeInTheDocument();
    expect(locationOf(router)).toContain('profiles=1');
    expect(locationOf(router)).not.toContain('manageProfiles');
  });

  it('opens from /p/<id>?profiles=1 directly', async () => {
    portal(`/p/${ORG_A}?profiles=1`);
    expect(await sheet()).toBeInTheDocument();
  });

  it('stays open when a firm submitter is sent on to Expenses (the old Profiles address)', async () => {
    const submitter = profile({ id: ORG_A, name: 'Firm', owned: false, role: 'SUBMITTER', firm: true });
    const { router } = portal(`/p/${ORG_A}?profiles=1`, me([submitter]));
    expect(await sheet()).toBeInTheDocument();
    expect(locationOf(router)).toBe(`/p/${ORG_A}/expenses?profiles=1`);
  });
});
