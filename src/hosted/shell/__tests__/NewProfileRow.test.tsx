import { beforeEach, describe, expect, it } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import type { Me } from '../../api/client';
import { ORG_A, ORG_B, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { PROFILE_CHIP_ID } from '../ProfileChip';

/**
 * BAR-76 (layout A): the sheet's New profile row carries the plan's business count before the tap; at the count it is
 * inert with Change plan beside it (Billing); none above Firm.
 */

const studio = profile({ id: ORG_A, name: 'Nour Studio', owned: true, type: 'BUSINESS', isPersonalDefault: false, writerOfRecord: null });
const home = profile({ id: ORG_B, name: 'Home', owned: true, type: 'PERSONAL', isPersonalDefault: true, writerOfRecord: null });

function account(owned: number, cap: number, plan: string, language: 'en' | 'ar' = 'en'): Me {
  const base = me([studio, home], language);
  return { ...base, billingStanding: 'open', limits: { ownedProfiles: owned + 1, maxOwnedProfiles: cap + 1, businesses: { owned, cap, plan } } };
}

function open(body: Me) {
  stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(body), 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
  return renderPortal(`/p/${ORG_A}/expenses`);
}

async function sheetOf(user: ReturnType<typeof open>['user']) {
  const chip = await waitFor(() => {
    const found = document.getElementById(PROFILE_CHIP_ID);
    if (!found) throw new Error('no chip yet');
    return found;
  });
  await user.click(chip);
  return screen.findByRole('dialog');
}

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});

describe('New profile row by plan', () => {
  it.each([
    [1, 3],
    [2, 3],
  ])('%i of %i: the count on the row, which opens New profile; no Change plan', async (owned, cap) => {
    const { user, router } = open(account(owned, cap, 'business'));
    const dialog = await sheetOf(user);
    const row = within(dialog).getByRole('button', { name: /New profile/ });
    expect(row).toHaveTextContent(`${owned} of ${cap} businesses`);
    expect(row).not.toHaveAttribute('aria-disabled');
    expect(within(dialog).queryByTestId('new-profile-change-plan')).not.toBeInTheDocument();
    await user.click(row);
    expect(locationOf(router)).toContain('newProfile=true');
  });

  it('3 of 3: inert, with Change plan beside it that opens Billing’s Change plan on Firm', async () => {
    const { user, router } = open(account(3, 3, 'business'));
    const dialog = await sheetOf(user);
    const row = within(dialog).getByRole('button', { name: /New profile/ });
    expect(row).toHaveTextContent('3 of 3 businesses');
    expect(row).toHaveAttribute('aria-disabled', 'true');
    await user.click(row);
    expect(locationOf(router)).not.toContain('newProfile');
    await user.click(within(dialog).getByTestId('new-profile-change-plan'));
    expect(locationOf(router)).toContain('step=change');
    expect(locationOf(router)).toContain('billingPlan=firm');
  });

  it('past the count (kept from before): still inert, the count as it is', async () => {
    const { user } = open(account(4, 3, 'business'));
    const row = within(await sheetOf(user)).getByRole('button', { name: /New profile/ });
    expect(row).toHaveTextContent('4 of 3 businesses');
    expect(row).toHaveAttribute('aria-disabled', 'true');
  });

  it('Starter at 1 of 1: Change plan opens Billing’s Subscribe on Solo', async () => {
    const { user, router } = open(account(1, 1, 'starter'));
    await user.click(within(await sheetOf(user)).getByTestId('new-profile-change-plan'));
    expect(locationOf(router)).toContain('step=subscribe');
    expect(locationOf(router)).toContain('billingPlan=solo');
  });

  it('Firm at 6 of 6: inert, nothing above to change to', async () => {
    const { user } = open(account(6, 6, 'firm'));
    const dialog = await sheetOf(user);
    expect(within(dialog).getByRole('button', { name: /New profile/ })).toHaveAttribute('aria-disabled', 'true');
    expect(within(dialog).queryByTestId('new-profile-change-plan')).not.toBeInTheDocument();
  });

  it('Arabic: the count and Change plan in Arabic', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const { user } = open(account(3, 3, 'business', 'ar'));
    const dialog = await sheetOf(user);
    expect(dialog).toHaveTextContent('3 من 3 ملفات تجارية');
    expect(within(dialog).getByTestId('new-profile-change-plan')).toHaveTextContent('تغيير برنامج الاشتراك');
  });

  it('MUT-896: a paused plan says until when, not that the plan ended', async () => {
    const paused = { state: 'READ_ONLY' as const, source: 'STRIPE' as const, paused: true, until: '2027-01-10T00:00:00.000Z' };
    const base = me([studio, { ...home, billing: paused }], 'en');
    const { user } = open({ ...base, billingStanding: 'read-only' });
    const row = within(await sheetOf(user)).getByRole('button', { name: /New profile/ });
    expect(row).toHaveTextContent(/Paused until .+\. No new profiles before then\./);
  });
});
