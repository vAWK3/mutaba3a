import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, screen, waitFor, within } from '@testing-library/react';
import type { Me, OperatorAccountPartner, OperatorPartnerTerms, PartnerReferralList, PartnerReport } from '../../../api/client';
import { fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/**
 * MUT-1020 (epic MUT-579): Operator › Partners. The server is stubbed. Money never sums across currencies, the drawer's
 * New link waits out its 5 s Undo, and the CSV goes through the step-up. The passkey sheet is the browser's.
 */
const browser = vi.hoisted(() => ({ startAuthentication: vi.fn(), saved: [] as Array<{ name: string }> }));
vi.mock('@simplewebauthn/browser', async (importOriginal) => {
  const real = await importOriginal<typeof import('@simplewebauthn/browser')>();
  return { ...real, startAuthentication: browser.startAuthentication, browserSupportsWebAuthn: () => true, browserSupportsWebAuthnAutofill: async () => false };
});
vi.mock('../../../data/download', async (importOriginal) => {
  const real = await importOriginal<typeof import('../../../data/download')>();
  return { ...real, saveBlobAs: (_: Blob, name: string) => void browser.saved.push({ name }) };
});

const NOW = new Date('2026-12-02T12:00:00.000Z');
const FRESH = '2026-12-02T12:08:00.000Z';
const CHALLENGE = { challengeId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc', publicKey: { challenge: 'abc', rpId: 'localhost', allowCredentials: [] } };
const ASSERTION = { id: 'cred', rawId: 'cred', type: 'public-key', response: { clientDataJSON: 'e30', authenticatorData: 'e30', signature: 'e30', userHandle: 'dQ' }, clientExtensionResults: {} };
const SAMIR = '55555555-aaaa-4aaa-8aaa-555555555555';

const operator = (locale: 'en' | 'ar' = 'en'): Me => {
  const account = me([profile()], locale);
  return { ...account, user: { ...account.user, operator: true } };
};

const funnel = { signedUp: 3, starter: 1, inTrial: 0, payingNow: 1, everPaid: 1, paidTwice: 0, retained30: 0, retained60: 0, retained90: 0, churned: 0, refunded: 0, conversionPct: 33.3, earned: 0 };
const report: PartnerReport = {
  from: '2026-01-01',
  to: '2026-12-02',
  partners: [
    {
      ...funnel,
      partnerUserId: SAMIR,
      partnerEmail: 'samir@books.example',
      revenue: [{ currency: 'ILS', amount: 3900 }, { currency: 'USD', amount: 1200 }],
      void: 1,
      expired: 0,
      bySource: { PARTNER_LINK: 2, PROVISIONED: 1, PILOT: 0, OPERATOR: 0 },
      flags: { sameCard: 1, memberOverlap: 0, burst: 0, partnerPays: 0 },
    },
  ],
  totals: { ...funnel, revenue: [{ currency: 'ILS', amount: 3900 }, { currency: 'USD', amount: 1200 }], void: 1, expired: 0 },
  organic: { ...funnel, signedUp: 40, conversionPct: 2.5, revenue: [{ currency: 'ILS', amount: 7800 }], earned: 0 },
};
const referrals: PartnerReferralList = {
  from: '2026-01-01',
  to: '2026-12-02',
  partnerUserId: SAMIR,
  referrals: [
    { clientId: 'a1b2c3d4e5f60718', source: 'PROVISIONED', status: 'PAYING', voidReason: null, signedUpAt: '2026-10-05T09:00:00.000Z', firstPaidAt: '2026-10-20T09:00:00.000Z', secondPaidAt: null, retained30: true, retained60: null, retained90: null, churnedAt: null, refunded: false, revenue: [{ currency: 'ILS', amount: 3900 }], flags: { sameCard: true, memberOverlap: false, burst: false, partnerPays: false } },
  ],
};
const account: OperatorAccountPartner = {
  referral: null,
  partner: { active: true, link: { code: 'ABC', url: 'https://app.example.test/join/ABC' }, counts: { signedUp: 3, paying: 1, expired: 0, void: 1 }, terms: { version: '2026-12-02', acceptedAt: '2026-12-01T10:00:00.000Z', current: true } },
};

const SHA = { ar: 'a'.repeat(64), en: 'b'.repeat(64), he: 'c'.repeat(64) };
const draftTerms: OperatorPartnerTerms = { version: '2026-12-02', state: 'DRAFT', finalAt: null, sha256: SHA, acceptances: 0, history: [] };
const finalTerms = (acceptances = 0): OperatorPartnerTerms => ({
  version: '2026-12-02',
  state: 'FINAL',
  finalAt: '2026-12-02T12:00:00.000Z',
  sha256: SHA,
  acceptances,
  history: [{ state: 'FINAL', sha256: SHA, createdBy: 'operator:me', createdAt: '2026-12-02T12:00:00.000Z' }],
});

function portal(extra: Record<string, Handler> = {}, who: Me = operator()) {
  const api = stubApi({
    'GET /v1/me': () => ok(who),
    'GET /v1/operator/signup-reviews': () => ok({ data: [], nextCursor: null, stepUpUntil: FRESH }),
    'GET /v1/operator/firm-requests': () => ok({ data: [], nextCursor: null, stepUpUntil: FRESH }),
    'GET /v1/operator/partners': () => ok(report),
    'GET /v1/operator/partner-terms': () => ok(draftTerms),
    [`GET /v1/operator/partners/${SAMIR}/referrals`]: () => ok(referrals),
    [`GET /v1/operator/accounts/${SAMIR}/partner`]: () => ok(account),
    [`POST /v1/operator/accounts/${SAMIR}/partner-link/rotate`]: () => ok({ code: 'NEW', url: 'https://app.example.test/join/NEW' }),
    'GET /v1/operator/partners/export.csv': () => new Response('﻿a,b\r\n', { status: 200, headers: { 'content-type': 'text/csv', 'content-disposition': 'attachment; filename="partners-2026-01-01-2026-12-02.csv"' } }),
    'POST /v1/operator/step-up/options': () => ok(CHALLENGE),
    'POST /v1/operator/step-up': () => ok({ stepUpUntil: FRESH }),
    ...extra,
  });
  return { ...renderPortal('/operator/partners'), api };
}

const rotations = (api: ReturnType<typeof portal>['api']) => api.calls.filter((c) => c.method === 'POST' && c.url.pathname.endsWith('/partner-link/rotate')).length;

beforeEach(() => {
  vi.useFakeTimers({ now: NOW, toFake: ['Date', 'setTimeout', 'clearTimeout'], shouldAdvanceTime: true });
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('__PASSKEY_RP_ID__', 'localhost');
  browser.startAuthentication.mockReset().mockResolvedValue(ASSERTION);
  browser.saved.length = 0;
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('Operator › Partners (MUT-1020)', () => {
  it('is a tab after Usage; the table has a row per partner, then Total, then No partner; revenue is one line per currency', async () => {
    portal();
    const tabs = await screen.findAllByRole('link', { name: /^(Usage|Partners)$/ });
    expect(tabs.map((a) => a.textContent)).toEqual(['Usage', 'Partners']);
    expect(screen.getByRole('link', { name: 'Partners' })).toHaveAttribute('aria-current', 'page');
    const table = await screen.findByRole('table');
    const rows = within(table).getAllByRole('row').filter((r) => r.hasAttribute('data-partner-row'));
    expect(rows.map((r) => r.getAttribute('data-partner-row'))).toEqual([SAMIR, 'total', 'organic']);
    const samir = within(rows[0]!);
    expect(samir.getByText('samir@books.example')).toBeInTheDocument();
    expect(samir.getByText('₪39').tagName).toBe('BDI');
    expect(samir.getByText('$12').tagName).toBe('BDI');
    expect(samir.queryByText(/₪51|\$51/)).toBeNull();
    expect(samir.getByText('33.3%')).toBeInTheDocument();
    expect(samir.getByText(/Same card/)).toBeInTheDocument();
    expect(within(rows[2]!).getByText('No partner')).toBeInTheDocument();
    expect(within(rows[2]!).getByText('40')).toBeInTheDocument();
  });

  it('range chips and source chips re-read the report with the chosen from, to and source', async () => {
    const { user, api } = portal();
    await screen.findByRole('table');
    const first = api.calls.find((c) => c.url.pathname === '/v1/operator/partners')!;
    expect(first.url.searchParams.get('from')).toBe('2026-01-01');
    expect(first.url.searchParams.get('to')).toBe('2026-12-02');
    expect(first.url.searchParams.get('source')).toBeNull();
    await user.click(screen.getByRole('radio', { name: 'This month' }));
    await user.click(screen.getByRole('radio', { name: 'Pilot' }));
    await waitFor(() => {
      const last = api.calls.filter((c) => c.url.pathname === '/v1/operator/partners').at(-1)!;
      expect(last.url.searchParams.get('from')).toBe('2026-12-01');
      expect(last.url.searchParams.get('source')).toBe('PILOT');
    });
    expect(screen.getByTestId('partners-range')).toHaveTextContent('December 2026');
  });

  it('the source chips name all four sources', async () => {
    portal();
    await screen.findByRole('table');
    for (const name of ['All sources', 'Link', 'Created by accountant', 'Pilot', 'Manual']) expect(screen.getByRole('radio', { name })).toBeInTheDocument();
  });

  it('an empty range says so', async () => {
    portal({ 'GET /v1/operator/partners': () => ok({ ...report, partners: [], totals: { ...report.totals, signedUp: 0 }, organic: { ...report.organic, signedUp: 0 } }) });
    expect(await screen.findByRole('heading', { name: 'No referrals in this period' })).toBeInTheDocument();
  });

  it('Export CSV steps up with the passkey, then downloads the file for the same range and source', async () => {
    const { user, api } = portal();
    await screen.findByRole('table');
    await user.click(screen.getByRole('radio', { name: 'Link' }));
    await user.click(await screen.findByRole('button', { name: 'Export CSV with passkey' }));
    await waitFor(() => expect(browser.saved).toEqual([{ name: 'partners-2026-01-01-2026-12-02.csv' }]));
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
    expect(api.calls.find((c) => c.url.pathname === '/v1/operator/partners/export.csv')?.url.searchParams.get('source')).toBe('PARTNER_LINK');
  });

  it('anyone but an operator goes Home and nothing is read', async () => {
    const { api } = portal({}, me([profile()], 'en'));
    await waitFor(() => expect(screen.queryByRole('link', { name: 'Partners' })).toBeNull());
    expect(api.calls.some((c) => c.url.pathname === '/v1/operator/partners')).toBe(false);
  });

  it('opens in Arabic, right to left, with Levantine month names in the range label', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal({}, operator('ar'));
    expect(await screen.findByRole('link', { name: 'الشركاء' })).toBeInTheDocument();
    expect(document.documentElement.dir).toBe('rtl');
    const label = (await screen.findByTestId('partners-range')).textContent ?? '';
    expect(label).toContain('كانون الثاني');
    expect(label).toContain('كانون الأول');
    expect(label).not.toMatch(/يناير|ديسمبر/);
  });
});

describe('the partner drawer', () => {
  async function openDrawer() {
    const view = portal();
    await view.user.click(await screen.findByRole('button', { name: 'samir@books.example' }));
    const dialog = await screen.findByRole('dialog');
    await within(dialog).findByText('a1b2c3d4e5f60718');
    return { ...view, dialog };
  }

  it('shows terms, the source split and the anonymised referrals with their source, status and flags', async () => {
    const { dialog } = await openDrawer();
    const d = within(dialog);
    expect(d.getByText('Accepted terms')).toBeInTheDocument();
    expect(d.getAllByText('Link').length).toBeGreaterThan(0);
    expect(d.getAllByText('Created by accountant').length).toBeGreaterThan(0);
    const item = within(dialog.querySelector('[data-client="a1b2c3d4e5f60718"]') as HTMLElement);
    expect(item.getByText('Paying')).toBeInTheDocument();
    expect(item.getByText('Same card')).toBeInTheDocument();
    expect(dialog.textContent).not.toContain('@studio');
  });

  it('New link waits out its 5 s: the call is not sent at once, and goes out when the time is up', async () => {
    const { user, api, dialog } = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'New link' }));
    expect(await within(dialog).findByText('New link created')).toBeInTheDocument();
    await act(async () => void (await vi.advanceTimersByTimeAsync(4000)));
    expect(rotations(api)).toBe(0);
    await act(async () => void (await vi.advanceTimersByTimeAsync(1500)));
    await waitFor(() => expect(rotations(api)).toBe(1));
  });

  it('Undo inside the window sends nothing', async () => {
    const { user, api, dialog } = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'New link' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Undo' }));
    await act(async () => void (await vi.advanceTimersByTimeAsync(10_000)));
    expect(rotations(api)).toBe(0);
    await waitFor(() => expect(within(dialog).queryByText('New link created')).toBeNull());
  });

  it('closing the drawer inside the window sends it at once', async () => {
    const { user, api, dialog } = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'New link' }));
    await within(dialog).findByText('New link created');
    await user.click(within(dialog).getAllByRole('button', { name: 'Close' })[0]!);
    await waitFor(() => expect(rotations(api)).toBe(1));
  });

  it('the page going away inside the window sends it at once', async () => {
    const { user, api, dialog } = await openDrawer();
    await user.click(within(dialog).getByRole('button', { name: 'New link' }));
    await within(dialog).findByText('New link created');
    act(() => void window.dispatchEvent(new Event('pagehide')));
    await waitFor(() => expect(rotations(api)).toBe(1));
  });
});

describe('the partner terms’ status (MUT-1065)', () => {
  it('while a draft: "Draft, not in force"; Mark final confirms, steps up with the passkey, and shows "In force from"', async () => {
    const { user, api } = portal({ 'PUT /v1/operator/partner-terms/status': () => ok(finalTerms()) });
    const panel = await screen.findByTestId('partner-terms-status');
    expect(panel).toHaveTextContent('Version of December 2, 2026');
    expect(panel).toHaveTextContent('Draft, not in force');
    await user.click(within(panel).getByRole('button', { name: 'Mark the partner terms final' }));
    expect(panel).toHaveTextContent('Partners can accept this version from now.');
    await user.click(within(panel).getByRole('button', { name: 'Mark final with passkey' }));
    await waitFor(() => expect(panel).toHaveTextContent('In force from December 2, 2026'));
    expect(panel).toHaveTextContent('Accepted by 0');
    expect(browser.startAuthentication).toHaveBeenCalledTimes(1);
    expect(api.calls.find((c) => c.method === 'PUT' && c.url.pathname === '/v1/operator/partner-terms/status')?.body).toEqual({ state: 'FINAL' });
    expect(within(panel).getByRole('button', { name: 'Back to draft' })).toBeInTheDocument();
  });

  it('Cancel leaves the terms as they are and sends nothing', async () => {
    const { user, api } = portal();
    const panel = await screen.findByTestId('partner-terms-status');
    await user.click(within(panel).getByRole('button', { name: 'Mark the partner terms final' }));
    await user.click(within(panel).getByRole('button', { name: 'Cancel' }));
    expect(panel).toHaveTextContent('Draft, not in force');
    expect(api.calls.some((c) => c.method === 'PUT')).toBe(false);
  });

  it('once a partner accepted: no Back to draft', async () => {
    portal({ 'GET /v1/operator/partner-terms': () => ok(finalTerms(2)) });
    const panel = await screen.findByTestId('partner-terms-status');
    expect(panel).toHaveTextContent('In force from December 2, 2026');
    expect(panel).toHaveTextContent('Accepted by 2');
    expect(within(panel).queryByRole('button', { name: 'Back to draft' })).toBeNull();
    expect(within(panel).queryByRole('button', { name: 'Mark the partner terms final' })).toBeNull();
  });

  it('Back to draft refused because a partner accepted meanwhile: says so in the row', async () => {
    const { user } = portal({
      'GET /v1/operator/partner-terms': () => ok(finalTerms(0)),
      'PUT /v1/operator/partner-terms/status': () => fail(409, 'CONFLICT', { reason: 'TERMS_ACCEPTED' }),
    });
    const panel = await screen.findByTestId('partner-terms-status');
    await user.click(within(panel).getByRole('button', { name: 'Back to draft' }));
    await user.click(within(panel).getByRole('button', { name: 'Back to draft with passkey' }));
    expect(await within(panel).findByRole('alert')).toHaveTextContent('A partner accepted this version. It stays in force.');
  });

  it('in Arabic: Levantine month names', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal({ 'GET /v1/operator/partner-terms': () => ok(finalTerms(0)) }, operator('ar'));
    const panel = await screen.findByTestId('partner-terms-status');
    expect(panel).toHaveTextContent('سارية اعتبارًا من 2 كانون الأول 2026');
  });
});
