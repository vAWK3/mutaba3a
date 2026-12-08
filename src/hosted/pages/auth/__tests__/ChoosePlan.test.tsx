import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { emptyProfileRoutes, fail, locationOf, me, ok, ORG_B, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { fakeTurnstile } from '../../../__tests__/turnstile';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { setMode } from '../../../session/mode';
import { parseChoosePlan } from '../choosePlan';

/**
 * MUT-365: the website's "Choose <plan>" opens `/choose-plan?plan=&period=`. Signed in, Billing › Subscribe opens on
 * that plan and period; signed out, /signup opens with them picked. Anything odd is a plain sign-up.
 */

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('parseChoosePlan', () => {
  it('keeps a paid plan and a period; the period defaults to a year', () => {
    expect(parseChoosePlan({ plan: 'business', period: 'month' })).toEqual({ plan: 'business', period: 'month' });
    expect(parseChoosePlan({ plan: 'solo' })).toEqual({ plan: 'solo', period: 'year' });
  });

  it('drops Starter, an unknown plan and an unknown period', () => {
    expect(parseChoosePlan({ plan: 'starter', period: 'year' })).toEqual({});
    expect(parseChoosePlan({ plan: 'gold' })).toEqual({});
    expect(parseChoosePlan({ plan: 'firm', period: 'week' })).toEqual({ plan: 'firm', period: 'year' });
    expect(parseChoosePlan({})).toEqual({});
  });
});

describe('/choose-plan', () => {
  it('signed out: opens /signup with the plan and period picked', async () => {
    setMode('local');
    fakeTurnstile();
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), 'GET /v1/self-service': () => ok({ signup: true, recovery: true }) });
    const view = renderPortal('/choose-plan?plan=business&period=year');
    await waitFor(() => expect(locationOf(view.router)).toBe('/signup?plan=business&period=year'));
  });

  it('signed out with no or a bad plan: a plain /signup', async () => {
    setMode('local');
    fakeTurnstile();
    stubApi({ 'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'), 'GET /v1/self-service': () => ok({ signup: true, recovery: true }) });
    const view = renderPortal('/choose-plan?plan=gold');
    await waitFor(() => expect(view.router.state.location.pathname).toBe('/signup'));
    // An odd plan may stay in the address; the page ignores it: no plan named on the button.
    expect(await screen.findByRole('button', { name: 'Continue' })).toBeInTheDocument();
  });

  it('signed in: Billing › Subscribe opens on the plan and period, on the first profile', async () => {
    setMode('remote');
    stubApi({ 'GET /v1/me': () => ok(me([profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null })])), ...emptyProfileRoutes() });
    const view = renderPortal('/choose-plan?plan=solo&period=month');
    await waitFor(() => {
      const href = locationOf(view.router);
      expect(href).toContain(`/p/${ORG_B}`);
      expect(href).toContain('billing=true');
      expect(href).toContain('step=subscribe');
      expect(href).toContain('billingPlan=solo');
      expect(href).toContain('billingInterval=month');
    });
  });
});
