import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_B, emptyProfileRoutes, me as baseMe, ok, profile, renderPortal, stubApi, type StubRequest } from '../../__tests__/harness';
import type { BillingEntitlement, BillingOverview, Me } from '../../api/client';
import { resetPortalUsageForTests } from '../../analytics/portalAnalytics';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { MOMENT_TIMING, useMomentStore } from '../momentStore';

const { trackPilotEvent } = vi.hoisted(() => ({ trackPilotEvent: vi.fn() }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPilotEvent }));

/**
 * MUT-1697 (epic MUT-1101, M2): the "now on Starter" sheet after the grace through the real portal, /v1 stubbed. Which moment comes is the
 * server's (choose.test.ts); this is when the portal names it, how it draws, and what it writes back.
 */
const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const ent = (): BillingEntitlement => ({ state: 'ACTIVE', source: 'STARTER', tier: null, until: null });
const RECAP = { from: iso(-40), to: iso(0), transactions: 137, allocationNumbers: 41, minutesSaved: 400, rows: [], starterDrops: [{ key: 'documents', used: 40, starterCap: 3 }] };
const ENDED = { cohort: 'dec-2026', endedAt: iso(-9), graceEndsAt: iso(-2), stage: 'grace_over', droppedSeenAt: null };
const PILOT = { cohort: 'dec-2026', startedAt: iso(-40), endsAt: iso(6), welcomeSeenAt: iso(-39), firstScanAt: null, firstInvoiceAt: null, pricesExpected: false, plans: [], stage: 'd7' };
const PILOT_OFFER = { id: 'pilot-plans-2026', percentOff: 50, endsAt: iso(13) };
const PLANS = ['solo', 'business', 'firm'].map((plan, i) => ({
  plan,
  catalog: { ILS: { month: [3900, 8900, 24900][i]!, year: [39000, 89000, 249000][i]! }, USD: { month: 1200, year: 12000 } },
  limits: { businesses: 1, partners: 0, documentsPerMonth: 50, scansPerMonth: 100 },
  launch: { id: 'pilot-plans-2026', firstYear: { ILS: [19500, 44500, 124500][i]!, USD: 6000 } },
  pilotOffer: PILOT_OFFER,
}));
const OFFER = { id: 'pilot-plans-2026', percentOff: 50, endsAt: PILOT_OFFER.endsAt, interval: 'year', eligible: true, firstYear: { ILS: 19500, USD: 6000 } };
const MOMENT = { id: 'notice.pilot_starter', class: 'service', interrupting: true, source: { kind: 'client', detector: 'pilot_starter_due' }, payload: {} };
const nextBody = (moment: unknown) => ({ moment, allowance: { inApp: 1, push: 1, validUntil: '2026-12-06T00:00:00.000Z' }, tipsLevel: 'normal', holdout: false, engine: true, off: [] });
const overview = (over: Record<string, unknown> = {}): BillingOverview =>
  ({ configured: true, subscription: null, canManage: false, trial: null, catalog: { ILS: { month: 8900, year: 89000 }, USD: null }, countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL'] }, coveredProfileIds: [ORG_B], offer: OFFER, yearlySwitch: null, plans: PLANS, billingAddress: { country: 'IL', line1: '1 Main', city: 'Haifa', postalCode: '12345' }, starter: { chosenAt: null, canContinueFree: false }, pilot: null, pilotEnded: ENDED, currentPlan: 'starter', pilotRecap: RECAP, ...over }) as unknown as BillingOverview;

function portal(billing: BillingOverview, options: { moment?: unknown; features?: string[]; profiles?: unknown[] } = {}) {
  const profiles = (options.profiles ?? [profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing: ent() })]) as Parameters<typeof baseMe>[0];
  const base = baseMe(profiles, 'en');
  const body: Me = { ...base, billingStanding: 'open', user: { ...base.user, features: options.features ?? ['moments'] } };
  const api = stubApi({
    'GET /v1/me': () => ok(body),
    'GET /v1/billing': () => ok(billing),
    'GET /v1/me/moments/next': () => ok(nextBody(options.moment === undefined ? MOMENT : options.moment)),
    'POST /v1/me/moments/events': () => ok({ accepted: 1, duplicates: 0 }),
    'POST /v1/billing/pilot-dropped-seen': () => ok({ first: true, droppedSeenAt: new Date().toISOString() }),
    'GET /v1/me/prompts/next': () => ok({ prompt: null }),
    ...emptyProfileRoutes(),
  });
  return { ...renderPortal(`/p/${ORG_B}`), api };
}
const nexts = (calls: StubRequest[]) => calls.filter((c) => c.url.pathname === '/v1/me/moments/next');
const events = (calls: StubRequest[]) => calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/me/moments/events').flatMap((c) => (c.body as { events: Array<Record<string, unknown>> }).events);
const original = { ...MOMENT_TIMING };

beforeEach(() => {
  localStorage.clear();
  sessionStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  resetPortalUsageForTests();
  useMomentStore.getState().reset();
  trackPilotEvent.mockClear();
  Object.assign(MOMENT_TIMING, { idleMs: 20, shownMs: 40 });
});
afterEach(() => Object.assign(MOMENT_TIMING, original));

describe('the "now on Starter" sheet (MUT-1697 M2)', () => {
  it('names notice.pilot_starter once the grace is over, and the creator sees the heading, the scene, the recap, the drops and that nothing is deleted', async () => {
    const { api } = portal(overview());
    const sheet = await screen.findByTestId('pilot-starter-sheet');
    expect(nexts(api.calls)[0]!.url.searchParams.get('candidates')).toContain('notice.pilot_starter');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent("You're now on Starter");
    expect(sheet.querySelector('[data-scene="pilot-ended"]')).toHaveClass('hp-scene--pilot-ended-settle');
    expect(within(sheet).getByTestId('pilot-recap-sheet-transactions')).toHaveTextContent('137 transactions recorded');
    expect(within(sheet).getByTestId('pilot-recap-drops')).toHaveTextContent('40 documents a month → 3');
    expect(within(sheet).getByText('Nothing is deleted.')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Choose a plan' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Later' })).toBeInTheDocument();
  });

  it('the first client to see the grace over reports it once and sends pilot_dropped_to_starter', async () => {
    const { api } = portal(overview());
    await screen.findByTestId('pilot-starter-sheet');
    await waitFor(() => expect(trackPilotEvent).toHaveBeenCalledWith('pilot_dropped_to_starter', { cohort: 'dec_2026' }));
    expect(api.calls.filter((c) => c.url.pathname === '/v1/billing/pilot-dropped-seen')).toHaveLength(1);
  });

  it('another device already reported it: no second report, no event, the sheet still comes (the ledger keeps it to once)', async () => {
    const { api } = portal(overview({ pilotEnded: { ...ENDED, droppedSeenAt: iso(-1) } }));
    await screen.findByTestId('pilot-starter-sheet');
    expect(api.calls.filter((c) => c.url.pathname === '/v1/billing/pilot-dropped-seen')).toHaveLength(0);
    expect(trackPilotEvent).not.toHaveBeenCalledWith('pilot_dropped_to_starter', expect.anything());
  });

  it('Later answers later and closes; Choose a plan answers accept and opens Billing', async () => {
    const first = portal(overview());
    await first.user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Later' }));
    await waitFor(() => expect(events(first.api.calls).find((e) => e.kind === 'answered')).toMatchObject({ momentId: 'notice.pilot_starter', answer: 'later', channel: 'portal' }));
    expect(screen.queryByTestId('pilot-starter-sheet')).toBeNull();
  });

  it('Choose a plan answers accept and opens Billing', async () => {
    const { user, api } = portal(overview());
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Choose a plan' }));
    await waitFor(() => expect(events(api.calls).find((e) => e.kind === 'answered')).toMatchObject({ momentId: 'notice.pilot_starter', answer: 'accept' }));
    expect(await screen.findByRole('dialog', { name: 'Billing' })).toBeInTheDocument();
  });

  it('is not named while the pilot runs, in the grace, or with PILOT_END off', async () => {
    for (const over of [{ pilot: PILOT, pilotEnded: null }, { pilotEnded: { ...ENDED, stage: 'grace', graceEndsAt: iso(5) } }, { pilotRecap: undefined }]) {
      const { api, unmount } = portal(overview(over), { moment: null });
      await screen.findByRole('link', { name: /^Settings/ });
      await new Promise((resolve) => setTimeout(resolve, 100));
      for (const call of nexts(api.calls)) expect(call.url.searchParams.get('candidates') ?? '').not.toContain('notice.pilot_starter');
      unmount();
    }
  });

  it('draws nothing when the arbiter did not choose it', async () => {
    const { api } = portal(overview(), { moment: null });
    await waitFor(() => expect(nexts(api.calls).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('pilot-starter-sheet')).toBeNull();
  });
});
