import { beforeEach, describe, expect, it } from 'vitest';
import { screen, within } from '@testing-library/react';
import { ORG_A, ORG_B, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import type { BillingEntitlement, BillingOverview, Me } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { PROFILE_CHIP_ID } from '../../shell/ProfileChip';

/** MUT-2607: an included account never reaches a plan screen it can't use; a paying one changes plan as before. */

const LIMITS = { businesses: 3, partners: 2, documentsPerMonth: 250, scansPerMonth: 500 };
const PLANS: NonNullable<BillingOverview['plans']> = [{ plan: 'business', catalog: { ILS: { month: 8900, year: 89000 }, USD: null }, limits: LIMITS }];

function billing(over: Partial<BillingOverview> = {}): BillingOverview {
  return {
    configured: true,
    subscription: null,
    canManage: false,
    trial: null,
    catalog: { ILS: { month: 3900, year: 39000 }, USD: null },
    countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL'] },
    coveredProfileIds: [ORG_A, ORG_B],
    offer: null,
    yearlySwitch: null,
    currentPlan: 'business',
    plans: PLANS,
    scheduledChange: null,
    pendingChange: null,
    planChange: { canUpgradeTo: [], canDowngradeTo: [] },
    ...over,
  } as BillingOverview;
}

const INCLUDED = { state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until: null } as BillingEntitlement;

function open(path: string, language: 'en' | 'ar' = 'en', features: string[] = []) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const base = me(
    [
      profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing: INCLUDED }),
      profile({ id: ORG_A, name: 'Studio', owned: true, type: 'BUSINESS', isPersonalDefault: false, writerOfRecord: null, billing: INCLUDED }),
    ],
    language,
  );
  const body: Me = {
    ...base,
    user: { ...base.user, features },
    billingStanding: 'open',
    plan: { current: 'business', businesses: null, soloTrialOffer: false },
    limits: { ownedProfiles: 5, maxOwnedProfiles: 4, businesses: { owned: 4, cap: 3, plan: 'business' } },
  } as Me;
  const api = stubApi({ ...emptyProfileRoutes(), 'GET /v1/me': () => ok(body), 'GET /v1/billing': () => ok(billing()), 'GET /v1/expenses': () => ok({ items: [], nextCursor: null }) });
  return { ...renderPortal(path), api };
}

beforeEach(() => localStorage.clear());

describe('included account: no plan screen', () => {
  it.each(['change', 'subscribe', 'switch', 'cancel'])('?step=%s shows Billing’s status: no plan list, no Confirm', async (step) => {
    const { api } = open(`/p/${ORG_A}/expenses?billing=true&step=${step}&billingPlan=firm`);
    const drawer = await screen.findByRole('dialog', { name: 'Billing' });
    await within(drawer).findByRole('heading', { level: 3 });
    expect(within(drawer).queryByRole('radio')).not.toBeInTheDocument();
    expect(within(drawer).queryByTestId('change-confirm')).not.toBeInTheDocument();
    expect(within(drawer).queryByRole('button', { name: /Change plan|Subscribe|Upgrade/ })).not.toBeInTheDocument();
    expect(api.calls.some((c) => c.url.pathname === '/v1/billing/plan-change/preview')).toBe(false);
  });

  it.each([
    ['en', 'Write to us'],
    ['ar', 'راسلنا'],
  ] as const)('at the business count (%s): the count and who to ask; no Change plan', async (language, ask) => {
    const { user } = open(`/p/${ORG_A}/expenses`, language);
    const chip = await screen.findByText((_, el) => el?.id === PROFILE_CHIP_ID);
    await user.click(chip);
    const sheet = await screen.findByRole('dialog');
    expect(await within(sheet).findByTestId('ask-for-business')).toHaveTextContent(ask);
    expect(within(sheet).queryByTestId('new-profile-change-plan')).not.toBeInTheDocument();
    expect(sheet).toHaveTextContent(language === 'en' ? '4 of 3 businesses' : /4/);
  });

  it('with support on, who to ask opens Ask', async () => {
    const { user, router } = open(`/p/${ORG_A}/expenses?newProfile=true`, 'en', ['support']);
    const drawer = await screen.findByRole('dialog', { name: /profile|business/i });
    const notice = await within(drawer).findByTestId('plan-limit-notice');
    expect(within(notice).queryByRole('button', { name: /Upgrade/ })).not.toBeInTheDocument();
    await user.click(await within(notice).findByTestId('ask-for-business'));
    expect(router.state.location.href).toContain('ask=help');
  });
});
