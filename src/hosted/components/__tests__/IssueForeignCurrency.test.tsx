import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/**
 * MUT-1868 (epic MUT-566, ADR-544): the issue drawer for a USD entry: Total (USD), one Shekel equivalent group from the
 * server's preview, the rate row with Change, the client's country and 0% export, and the refusals. Opened from To issue.
 */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const CLIENT_ID = 'c1111111-1111-4111-8111-111111111111';
const ENTRY = 'e0000000-0000-4000-8000-000000000001';
const customer = (country: string | null) => ({ id: CLIENT_ID, name: 'Northwind Labs', version: 3, country, taxId: null, kind: 'BUSINESS', vatTreatment: null });

const RULES = {
  country: 'IL',
  live: true,
  rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS', 'USD', 'EUR', 'JOD'], foreign: ['USD', 'EUR', 'JOD'], rateSource: 'BOI' },
    languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
    vat: { perLineExemption: true },
    documentTypes: [{ type: 'TAX_INVOICE', vatBearing: true, takesPayment: false, hasDueDate: true, needsCustomer: true }],
    dealerTypes: [],
    clearance: null,
    vatTreatments: [
      { value: 'STANDARD', legendKey: null },
      { value: 'ZERO_RATED_EXPORT', legendKey: 'IL.ZERO_RATED_EXPORT' },
    ],
  },
};

const fxOf = (rate: string, source: 'BOI' | 'ISSUER', proposed: { rate: string; rateDate: string; source: string } | null = null) => ({ baseCurrency: 'ILS', rate, rateDate: '2026-12-11', source, proposed, netBase: '15477.00', vatBase: '0.00', grossBase: '15477.00' });
const previewOf = (over: Record<string, unknown> = {}) => ({
  lines: [{ net: '4250.00', vat: '0.00', gross: '4250.00' }],
  net: '4250.00',
  vat: '0.00',
  gross: '4250.00',
  vatRateBasisPoints: 0,
  fx: fxOf('3.64200000', 'BOI'),
  vatTreatment: 'ZERO_RATED_EXPORT',
  allocation: null,
  creditNote: null,
  warnings: [],
  ...over,
});

const DUE = {
  view: 'to-issue',
  groups: [{ customerId: CLIENT_ID, items: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0001' }, customerId: CLIENT_ID, amount: '4250.00', currency: 'USD', date: '2026-12-11', issuable: true, reason: null, action: 'ISSUE', appliesToDocumentId: null }] }],
  counts: { total: 1, byKind: { TAX_INVOICE: 1 } },
};

function portal(options: { country?: string | null; routes?: Record<string, Handler>; rules?: Handler } = {}) {
  const shop: HostedProfile = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false }) as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing'];
  const previews: Array<Record<string, unknown>> = [];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/rules': options.rules ?? (() => ok(RULES)),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'CUSTOMER' }),
    'GET /v1/customers': () => ok({ items: [customer(null)], nextCursor: null }),
    [`GET /v1/customers/${CLIENT_ID}`]: () => ok(customer(options.country === undefined ? 'DE' : options.country)),
    'GET /v1/documents-due': () => ok(DUE),
    'GET /v1/documents-due/count': () => ok({ total: 1 }),
    'POST /v1/issued-documents/preview': (r) => {
      previews.push(r.body as Record<string, unknown>);
      return ok(previewOf());
    },
    ...options.routes,
  });
  return { ...renderPortal(`/p/${ORG_A}/documents/to-issue`), api, previews };
}
const openDrawer = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByTestId(`due-issue-${ENTRY}`));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the issue drawer for a USD entry (MUT-1868)', () => {
  it('AC1-2: sends the entry’s currency, reads Total (USD) and shows the Shekel equivalent and the rate row from the preview', async () => {
    const { user, previews } = portal();
    const drawer = await openDrawer(user);
    await waitFor(() => expect(previews.length).toBeGreaterThan(0));
    expect(previews[0]).toMatchObject({ currency: 'USD' });
    expect(previews[0]).not.toHaveProperty('fxRateOverride');
    expect(await drawer.findByText('Total (USD)')).toBeInTheDocument();
    const group = await drawer.findByTestId('issue-shekel');
    expect(within(group).getByText('Shekel equivalent')).toBeInTheDocument();
    await waitFor(() => expect(within(group).getByTestId('shekel-gross').textContent).toMatch(/15,477\.00/));
    expect(within(group).getByTestId('rate-row').textContent).toMatch(/Official rate 3\.6420 · /);
    expect(within(group).getByTestId('rate-change')).toBeInTheDocument();
  });

  it('AC3: a client abroad shows the chip with the country; switching to VAT sends STANDARD', async () => {
    const { user, previews } = portal();
    const drawer = await openDrawer(user);
    const chip = await drawer.findByRole('button', { name: /Germany · 0% VAT · export of services/ });
    await user.click(chip);
    await user.click(await screen.findByRole('menuitem', { name: /^VAT/ }));
    await waitFor(() => expect(previews.some((p) => p.vatTreatment === 'STANDARD')).toBe(true));
  });

  it('AC3: a client in Israel never sees the treatment chip', async () => {
    const { user } = portal({ country: 'IL' });
    const drawer = await openDrawer(user);
    await drawer.findByTestId('issue-shekel');
    expect(drawer.queryByTestId('vat-treatment')).toBeNull();
  });

  it('AC5: a client with no country is asked once; Israel saves it and the totals follow', async () => {
    let saved: unknown = null;
    const { user, previews } = portal({
      country: null,
      routes: { [`PATCH /v1/customers/${CLIENT_ID}`]: (r) => { saved = r.body; return ok(customer('IL')); } },
    });
    const drawer = await openDrawer(user);
    expect(await drawer.findByText('Where is Northwind Labs based?')).toBeInTheDocument();
    expect(previews).toHaveLength(0);
    await user.click(drawer.getByTestId('country-israel'));
    await waitFor(() => expect(saved).toMatchObject({ country: 'IL' }));
  });

  it('MUT-1958: Abroad is a pick, then Save; picking a country alone saves nothing, and the save carries only the country', async () => {
    const saves: unknown[] = [];
    const { user } = portal({
      country: null,
      routes: { [`PATCH /v1/customers/${CLIENT_ID}`]: (r) => { saves.push(r.body); return ok(customer('DE')); } },
    });
    const drawer = await openDrawer(user);
    await user.click(await drawer.findByTestId('country-abroad'));
    await user.selectOptions(drawer.getByTestId('country-select'), 'DE');
    expect(saves).toHaveLength(0);
    await user.click(drawer.getByTestId('country-save'));
    await waitFor(() => expect(saves).toEqual([{ country: 'DE' }]));
  });

  it('AC3 (F4): Change opens the rate field; typing sends fxRateOverride, Done keeps it and counts fx_rate_overridden; an invalid rate disables Done', async () => {
    const seen: Array<Record<string, unknown>> = [];
    const { user } = portal({
      routes: {
        'POST /v1/issued-documents/preview': (r) => {
          const body = r.body as { fxRateOverride?: { rate: string } };
          seen.push(body);
          return ok(previewOf(body.fxRateOverride ? { fx: fxOf(`${body.fxRateOverride.rate}0000`, 'ISSUER', { rate: '3.64200000', rateDate: '2026-12-11', source: 'BOI' }) } : {}));
        },
      },
    });
    const drawer = await openDrawer(user);
    await user.click(await drawer.findByTestId('rate-change'));
    const field = await screen.findByRole('textbox', { name: 'Rate' });
    expect(screen.getByTestId('rate-reference').textContent).toMatch(/Official rate 3\.6420/);
    await user.clear(field);
    expect(screen.getByText('Enter a rate above zero.')).toBeInTheDocument();
    expect(screen.getByTestId('rate-done')).toBeDisabled();
    await user.type(field, '3.6');
    await waitFor(() => expect(seen.some((p) => (p.fxRateOverride as { rate: string } | undefined)?.rate === '3.6')).toBe(true));
    await user.click(screen.getByTestId('rate-done'));
    expect(await drawer.findByText(/Your rate 3\.6000/)).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('fx_rate_overridden', { currency_kind: 'foreign', direction: 'down', far: false });
  });

  it('Use the official rate drops the person’s rate with no confirm', async () => {
    const { user, previews } = portal();
    const drawer = await openDrawer(user);
    await user.click(await drawer.findByTestId('rate-change'));
    await user.click(await screen.findByTestId('rate-use-official'));
    await waitFor(() => expect(screen.queryByTestId('rate-popover')).toBeNull());
    expect(previews.every((p) => !('fxRateOverride' in p))).toBe(true);
  });

  it('AC4/6: FX_RATE_UNAVAILABLE shows the banner with Try again and Set a rate, and Issue stays disabled', async () => {
    const { user } = portal({ routes: { 'POST /v1/issued-documents/preview': () => fail(422, 'VALIDATION_FAILED', { reason: 'FX_RATE_UNAVAILABLE' }) } });
    const drawer = await openDrawer(user);
    const banner = await drawer.findByTestId('fx-unavailable');
    expect(within(banner).getByText('No official rate right now.')).toBeInTheDocument();
    expect(within(banner).getByTestId('fx-try-again')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-submit')).toBeDisabled();
    await user.click(within(banner).getByTestId('fx-set-rate'));
    expect(await screen.findByTestId('rate-popover')).toBeInTheDocument();
    expect(screen.queryByTestId('rate-reference')).toBeNull();
  });

  it('AC11: document_issued carries currency_kind, vat_treatment and rate_source', async () => {
    const { user } = portal({
      routes: { 'POST /v1/issued-documents': (r) => ok({ id: 'doc-1', ...(r.body as object), docType: 'TAX_INVOICE', allocationSource: null, vatTreatment: 'ZERO_RATED_EXPORT', fx: fxOf('3.64200000', 'BOI') }, 201) },
    });
    const drawer = await openDrawer(user);
    await drawer.findByTestId('rate-change');
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_issued', { doc_type: 'tax_invoice', has_order_ref: false, allocation: 'none', allocation_skipped: 'none', buyer_step: 'preset', currency_kind: 'foreign', currency_chosen: false, vat_treatment: 'zero_rated_export', rate_source: 'official' }));
  });

  it('AC9: with the gate off (no foreign currencies in the rules) there is no chip and no country question', async () => {
    const off = { ...RULES, rules: { ...RULES.rules, currency: { ...RULES.rules.currency, foreign: [] }, vatTreatments: [{ value: 'STANDARD', legendKey: null }] } };
    const { user } = portal({ rules: () => ok(off), country: null });
    const drawer = await openDrawer(user);
    await drawer.findByTestId('issue-submit');
    expect(drawer.queryByTestId('country-ask')).toBeNull();
    expect(drawer.queryByTestId('vat-treatment')).toBeNull();
  });
});
