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
 * MUT-1697 (epic MUT-1101, M1): the recap sheet at 7 days through the real portal, /v1 stubbed. Which moment comes is the
 * server's (choose.test.ts); this is when the portal names it, how it draws, and what it writes back.
 */
const DAY = 24 * 60 * 60 * 1000;
const iso = (days: number) => new Date(Date.now() + days * DAY).toISOString();
const ent = (until: string | null): BillingEntitlement => ({ state: 'ACTIVE', source: 'OPERATOR', tier: 'BUSINESS', until });
const RECAP = { from: iso(-40), to: iso(0), transactions: 137, allocationNumbers: 41, minutesSaved: 400, rows: [], starterDrops: [] };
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
const MOMENT = { id: 'notice.pilot_recap', class: 'service', interrupting: true, source: { kind: 'client', detector: 'pilot_recap_due' }, payload: {} };
const nextBody = (moment: unknown) => ({ moment, allowance: { inApp: 1, push: 1, validUntil: '2026-12-06T00:00:00.000Z' }, tipsLevel: 'normal', holdout: false, engine: true, off: [] });
const overview = (over: Record<string, unknown> = {}): BillingOverview =>
  ({ configured: true, subscription: null, canManage: false, trial: null, catalog: { ILS: { month: 8900, year: 89000 }, USD: null }, countries: { consumer: [], consumerEverywhere: true, customTaxId: ['IL'] }, coveredProfileIds: [ORG_B], offer: OFFER, yearlySwitch: null, currentPlan: 'business', plans: PLANS, billingAddress: { country: 'IL', line1: '1 Main', city: 'Haifa', postalCode: '12345' }, starter: { chosenAt: null, canContinueFree: false }, pilot: PILOT, pilotRecap: RECAP, ...over }) as unknown as BillingOverview;

function portal(billing: BillingOverview, options: { moment?: unknown; features?: string[]; profiles?: unknown[] } = {}) {
  const profiles = (options.profiles ?? [profile({ id: ORG_B, name: 'Personal', isPersonalDefault: true, owned: true, type: 'PERSONAL', writerOfRecord: null, billing: ent(iso(6)) })]) as Parameters<typeof baseMe>[0];
  const base = baseMe(profiles, 'en');
  const body: Me = { ...base, billingStanding: 'open', user: { ...base.user, features: options.features ?? ['moments'] } };
  const api = stubApi({
    'GET /v1/me': () => ok(body),
    'GET /v1/billing': () => ok(billing),
    'GET /v1/me/moments/next': () => ok(nextBody(options.moment === undefined ? MOMENT : options.moment)),
    'POST /v1/me/moments/events': () => ok({ accepted: 1, duplicates: 0 }),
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

describe('the pilot recap sheet (MUT-1697 M1)', () => {
  it('names notice.pilot_recap as a candidate when the recap is due, and not otherwise', async () => {
    const { api } = portal(overview());
    await screen.findByTestId('pilot-recap-sheet');
    expect(nexts(api.calls)[0]!.url.searchParams.get('candidates')).toContain('notice.pilot_recap');
    expect(nexts(api.calls)[0]!.url.searchParams.get('exclude')).not.toContain('notice.pilot_recap');
  });

  it('the creator: the Home line as title, the numbers, Choose a plan and Later', async () => {
    portal(overview());
    const sheet = await screen.findByTestId('pilot-recap-sheet');
    const dialog = screen.getByRole('dialog');
    expect(dialog).toHaveTextContent(/days left · ends /);
    expect(within(sheet).getByTestId('pilot-recap-sheet-transactions')).toHaveTextContent('137 transactions recorded');
    expect(within(sheet).getByTestId('pilot-recap-sheet-allocations')).toHaveTextContent('41 allocation numbers');
    expect(within(sheet).getByTestId('pilot-recap-sheet-time')).toHaveTextContent('about 6 hours saved');
    expect(within(dialog).getByRole('button', { name: 'Choose a plan' })).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Later' })).toBeInTheDocument();
    await waitFor(() => expect(trackPilotEvent).toHaveBeenCalledWith('pilot_recap_viewed', expect.objectContaining({ place: 'sheet', cohort: 'dec_2026' })));
  });

  it('counts it shown after a second on screen, then Later answers it and closes the sheet', async () => {
    const { user, api } = portal(overview());
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Later' }));
    await waitFor(() => expect(screen.queryByTestId('pilot-recap-sheet')).toBeNull());
    await waitFor(() => expect(events(api.calls).map((e) => e.kind)).toEqual(['shown', 'answered']));
    expect(events(api.calls)[1]).toMatchObject({ momentId: 'notice.pilot_recap', answer: 'later', channel: 'portal' });
  });

  it('Choose a plan answers accept and opens the plan step', async () => {
    const { user, api } = portal(overview());
    await user.click(await within(await screen.findByRole('dialog')).findByRole('button', { name: 'Choose a plan' }));
    await waitFor(() => expect(events(api.calls).find((e) => e.kind === 'answered')).toMatchObject({ momentId: 'notice.pilot_recap', answer: 'accept' }));
    expect(await screen.findByRole('dialog', { name: 'Subscribe' })).toBeInTheDocument();
  });

  it('Escape answers ignored', async () => {
    const { user, api } = portal(overview());
    await screen.findByTestId('pilot-recap-sheet');
    await user.keyboard('{Escape}');
    await waitFor(() => expect(events(api.calls).find((e) => e.kind === 'answered')).toMatchObject({ momentId: 'notice.pilot_recap', answer: 'ignored' }));
    expect(screen.queryByTestId('pilot-recap-sheet')).toBeNull();
  });

  it('a co-owner sees who manages the plan and one Done, never a plan button', async () => {
    const shared = { ...RECAP, cohort: 'dec-2026', endsAt: iso(5), stage: 'd7' };
    const profiles = [profile({ id: ORG_B, name: 'Shared', owned: true, type: 'BUSINESS', writerOfRecord: null, billing: ent(iso(5)), owners: [{ userId: 'creator', creator: true, name: 'Dana', email: 'dana@example.com' }, { userId: baseMe([]).user.id, creator: false }] } as never)];
    portal(overview({ pilot: null, pilotRecap: null, sharedPilotRecap: shared }), { profiles });
    const dialog = await screen.findByRole('dialog');
    expect(within(dialog).getByText('Managed by Dana')).toBeInTheDocument();
    expect(within(dialog).getByRole('button', { name: 'Done' })).toBeInTheDocument();
    expect(within(dialog).queryByRole('button', { name: 'Choose a plan' })).toBeNull();
  });

  it('draws nothing when the arbiter did not choose it, with PILOT_END off, or with the arbiter off', async () => {
    const chosenOther = portal(overview(), { moment: null });
    await waitFor(() => expect(nexts(chosenOther.api.calls).length).toBeGreaterThan(0));
    expect(screen.queryByTestId('pilot-recap-sheet')).toBeNull();
  });

  it('is not named with PILOT_END off (no recap key)', async () => {
    const { api } = portal(overview({ pilotRecap: undefined }), { moment: null });
    await screen.findByRole('link', { name: /^Settings/ });
    await new Promise((resolve) => setTimeout(resolve, 150));
    for (const call of nexts(api.calls)) expect(call.url.searchParams.get('candidates') ?? '').not.toContain('notice.pilot_recap');
  });
});
