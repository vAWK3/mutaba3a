import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { IssuingSetup } from '../../api/client';

/**
 * MUT-1955 (epic MUT-566, Basel's pick B+C): the currency chosen on the document itself. A pill on the lines' head and
 * the totals (B), the client's last currency offered under the client (C), a lock with one line for an entry's
 * currency, and nothing at all while foreign currencies are off.
 */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const CLIENT_ID = 'c1111111-1111-4111-8111-111111111111';
const ENTRY = 'e0000000-0000-4000-8000-000000000001';
const customer = (lastCurrency: string | null = null) => ({ id: CLIENT_ID, name: 'Mira Export', version: 3, country: 'IL', taxId: '516123452', kind: 'BUSINESS', vatTreatment: null, lastCurrency });

const rulesWith = (foreign: string[]) => ({
  country: 'IL',
  live: true,
  rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS', ...foreign], foreign, rateSource: foreign.length ? 'BOI' : null },
    languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
    vat: { perLineExemption: true },
    documentTypes: [{ type: 'TAX_INVOICE', vatBearing: true, takesPayment: false, hasDueDate: true, needsCustomer: true }],
    dealerTypes: [],
    clearance: null,
    vatTreatments: [{ value: 'STANDARD', legendKey: null }],
  },
});
const ON = ['USD', 'EUR', 'JOD'];

const fx = { baseCurrency: 'ILS', rate: '3.62000000', rateDate: '2026-12-18', source: 'BOI', proposed: null, netBase: '18100.00', vatBase: '0.00', grossBase: '18100.00' };
const previewFor = (body: { currency?: string }) => ({
  lines: [{ net: '5000.00', vat: '900.00', gross: '5900.00' }],
  net: '5000.00',
  vat: '900.00',
  gross: '5900.00',
  vatRateBasisPoints: 1800,
  fx: body.currency && body.currency !== 'ILS' ? fx : null,
  vatTreatment: 'STANDARD',
  allocation: null,
  allocationSkipped: null,
  creditNote: null,
  warnings: [],
});

const DUE = {
  view: 'to-issue',
  groups: [{ customerId: CLIENT_ID, items: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-2026-0001' }, customerId: CLIENT_ID, amount: '5000.00', currency: 'USD', date: '2026-12-18', issuable: true, reason: null, action: 'ISSUE', appliesToDocumentId: null }] }],
  counts: { total: 1, byKind: { TAX_INVOICE: 1 } },
};

function portal(options: { foreign?: string[]; lastCurrency?: string | null; routes?: Record<string, Handler>; path?: string; savedItems?: unknown[] } = {}) {
  const shop = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false });
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', ...(options.savedItems ? ['saved_items'] : [])];
  const previews: Array<Record<string, unknown>> = [];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/rules': () => ok(rulesWith(options.foreign ?? ON)),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'CUSTOMER' }),
    'GET /v1/customers': () => ok({ items: [customer(options.lastCurrency ?? null)], nextCursor: null }),
    [`GET /v1/customers/${CLIENT_ID}`]: () => ok(customer(options.lastCurrency ?? null)),
    ...(options.savedItems ? { 'GET /v1/saved-items': () => ok({ items: options.savedItems }) } : {}),
    'GET /v1/documents-due': () => ok(DUE),
    'GET /v1/documents-due/count': () => ok({ total: 1 }),
    'POST /v1/issued-documents/preview': (r) => {
      previews.push(r.body as Record<string, unknown>);
      return ok(previewFor(r.body as { currency?: string }));
    },
    ...options.routes,
  });
  return { ...renderPortal(options.path ?? `/p/${ORG_A}/owed`), api, previews };
}
type User = ReturnType<typeof renderPortal>['user'];
const openNew = async (user: User) => {
  await user.click(await screen.findByTestId('issue-open'));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
const openFromOwed = async (user: User) => {
  await user.click(await screen.findByTestId(`due-issue-${ENTRY}`));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
const fill = async (user: User, drawer: ReturnType<typeof within>) => {
  await user.type(drawer.getByLabelText('Client'), 'Mira');
  await user.click(await drawer.findByRole('option', { name: /Mira Export/ }));
  await user.type(drawer.getByLabelText('Description'), 'Website design');
  await user.type(drawer.getByLabelText('Price'), '5000');
};
const lastPreview = (previews: Array<Record<string, unknown>>) => previews.at(-1) ?? {};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the currency on the document (MUT-1955)', () => {
  it('Q8: with foreign currencies off there is no control at all, and the document is in shekels', async () => {
    const { user, previews } = portal({ foreign: [] });
    const drawer = await openNew(user);
    await fill(user, drawer);
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'ILS' }));
    expect(drawer.queryByTestId('issue-currency-lines')).toBeNull();
    expect(drawer.queryByTestId('issue-currency-totals')).toBeNull();
  });

  it('AC2: opens in ILS with the pill on the lines and the totals, listing ILS first, then the pack’s currencies', async () => {
    const { user, previews } = portal();
    const drawer = await openNew(user);
    const pill = await drawer.findByTestId('issue-currency-lines');
    expect(pill).toHaveValue('ILS');
    expect(within(pill).getAllByRole('option').map((o) => o.textContent)).toEqual(['ILS ₪', 'USD $', 'EUR €', 'JOD']);
    expect(drawer.getByTestId('issue-currency-totals')).toHaveValue('ILS');
    await fill(user, drawer);
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'ILS' }));
    expect(drawer.queryByTestId('issue-shekel')).toBeNull();
  });

  it('AC1, Q3: USD keeps the typed numbers, shows the shekel equivalent, and back to ILS removes it; each change is counted', async () => {
    const { user, previews } = portal();
    const drawer = await openNew(user);
    await fill(user, drawer);
    await user.selectOptions(await drawer.findByTestId('issue-currency-lines'), 'USD');
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'USD', lines: [expect.objectContaining({ unitPrice: '5000.00' })] }));
    expect(await drawer.findByTestId('issue-shekel')).toBeInTheDocument();
    expect(drawer.getByText('Total (USD)')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-currency-totals')).toHaveValue('USD');
    expect(trackPortal).toHaveBeenCalledWith('document_currency_changed', { from_kind: 'base', to_kind: 'foreign', via: 'menu', doc_type: 'tax_invoice' });
    await user.selectOptions(drawer.getByTestId('issue-currency-totals'), 'ILS');
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'ILS', lines: [expect.objectContaining({ unitPrice: '5000.00' })] }));
    await waitFor(() => expect(drawer.queryByTestId('issue-shekel')).toBeNull());
    expect(drawer.getByLabelText('Price')).toHaveValue('5000');
    expect(trackPortal).toHaveBeenCalledWith('document_currency_changed', { from_kind: 'foreign', to_kind: 'base', via: 'menu', doc_type: 'tax_invoice' });
  });

  it('§2.3: a rate typed for USD is dropped when the currency changes', async () => {
    const { user, previews } = portal();
    const drawer = await openNew(user);
    await fill(user, drawer);
    await user.selectOptions(await drawer.findByTestId('issue-currency-lines'), 'USD');
    await user.click(await drawer.findByTestId('rate-change'));
    const field = await screen.findByRole('textbox', { name: 'Rate' });
    await user.clear(field);
    await user.type(field, '3.7');
    await user.click(screen.getByTestId('rate-done'));
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'USD', fxRateOverride: { rate: '3.7' } }));
    await user.selectOptions(drawer.getByTestId('issue-currency-lines'), 'EUR');
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'EUR' }));
    expect(lastPreview(previews)).not.toHaveProperty('fxRateOverride');
  });

  it('AC3, Q2: from a USD amount to collect the currency is locked with its label; a tap shows one line and counts it', async () => {
    const { user, previews } = portal({ path: `/p/${ORG_A}/documents/to-issue` });
    const drawer = await openFromOwed(user);
    const pill = await drawer.findByTestId('issue-currency-lines');
    expect(pill.tagName).toBe('BUTTON');
    expect(pill).toHaveAttribute('data-locked', 'owed');
    expect(pill).toHaveTextContent('USD $');
    expect(drawer.getByText('Currency of the amount to collect')).toBeInTheDocument();
    expect(drawer.queryByTestId('issue-currency-locked-tip')).toBeNull();
    await user.click(pill);
    expect(await drawer.findByTestId('issue-currency-locked-tip')).toHaveTextContent('A document keeps the currency of the amount to collect.');
    expect(trackPortal).toHaveBeenCalledWith('document_currency_locked_shown', { source: 'owed', doc_type: 'tax_invoice' });
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'USD' }));
  });

  it('S3: a 422 ENTRY_MISMATCH on the currency reads as the lock’s line, not a general failure', async () => {
    const { user } = portal({
      path: `/p/${ORG_A}/documents/to-issue`,
      routes: { 'POST /v1/issued-documents': () => fail(422, 'VALIDATION_FAILED', { reason: 'ENTRY_MISMATCH', mismatch: 'currency', field: 'fromEntry' }) },
    });
    const drawer = await openFromOwed(user);
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByText('A document keeps the currency of the amount to collect.')).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('document_currency_locked_shown', { source: 'owed', doc_type: 'tax_invoice' });
  });

  it('Q5 follow-up: a JOD price with three decimals picked onto a USD document keeps its number and says the currency cannot hold it; editing the price clears the line', async () => {
    const item = { id: 'a3333333-1111-4111-8111-111111111111', names: { en: 'Survey day' }, kind: 'SERVICE', unitPrice: '12.345', currency: 'JOD', pricesIncludeVat: false, vatExempt: false, unit: null, archivedAt: null, useCount: 1, lastUsedAt: null, version: 1 };
    const { user } = portal({ savedItems: [item] });
    const drawer = await openNew(user);
    await user.selectOptions(await drawer.findByTestId('issue-currency-lines'), 'USD');
    await user.type(drawer.getByLabelText('Description'), 'Survey');
    await user.click((await drawer.findAllByTestId('line-picker-option'))[0]!);
    expect(drawer.getByLabelText('Price')).toHaveValue('12.345');
    expect(await drawer.findByText('Up to 2 decimals in USD.')).toBeInTheDocument();
    await user.clear(drawer.getByLabelText('Price'));
    await user.type(drawer.getByLabelText('Price'), '12.35');
    expect(drawer.queryByText('Up to 2 decimals in USD.')).toBeNull();
  });

  it('Q5 follow-up: the same JOD price on a JOD document is fine, three decimals sent as typed', async () => {
    const item = { id: 'a3333333-1111-4111-8111-111111111111', names: { en: 'Survey day' }, kind: 'SERVICE', unitPrice: '12.345', currency: 'JOD', pricesIncludeVat: false, vatExempt: false, unit: null, archivedAt: null, useCount: 1, lastUsedAt: null, version: 1 };
    const { user, previews } = portal({ savedItems: [item] });
    const drawer = await openNew(user);
    await user.selectOptions(await drawer.findByTestId('issue-currency-lines'), 'JOD');
    await user.type(drawer.getByLabelText('Client'), 'Mira');
    await user.click(await drawer.findByRole('option', { name: /Mira Export/ }));
    await user.type(drawer.getByLabelText('Description'), 'Survey');
    await user.click((await drawer.findAllByTestId('line-picker-option'))[0]!);
    expect(drawer.queryByText(/decimals in JOD/)).toBeNull();
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'JOD', lines: [expect.objectContaining({ unitPrice: '12.345' })] }));
  });

  it('option C: a client last billed in USD is offered USD under the client; taking it changes the currency and counts the offer', async () => {
    const { user, previews } = portal({ lastCurrency: 'USD' });
    const drawer = await openNew(user);
    await fill(user, drawer);
    const offer = await drawer.findByTestId('issue-currency-offer');
    // The code is isolated LTR inside the sentence (U+2066 … U+2069), so it reads right in Arabic and Hebrew too.
    expect(offer).toHaveTextContent(/Issue in \u2066USD\u2069\?/);
    await user.click(within(offer).getByTestId('issue-currency-offer-take'));
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'USD' }));
    expect(drawer.queryByTestId('issue-currency-offer')).toBeNull();
    expect(trackPortal).toHaveBeenCalledWith('document_currency_changed', { from_kind: 'base', to_kind: 'foreign', via: 'offer', doc_type: 'tax_invoice' });
  });

  it('option C: keeping the current currency hides the offer and changes nothing; no offer without a last currency', async () => {
    const { user, previews } = portal({ lastCurrency: 'USD' });
    const drawer = await openNew(user);
    await fill(user, drawer);
    await user.click(within(await drawer.findByTestId('issue-currency-offer')).getByTestId('issue-currency-offer-keep'));
    expect(drawer.queryByTestId('issue-currency-offer')).toBeNull();
    await waitFor(() => expect(lastPreview(previews)).toMatchObject({ currency: 'ILS' }));
    expect(trackPortal).not.toHaveBeenCalledWith('document_currency_changed', expect.anything());
  });

  it('document_issued says whether the person chose the currency', async () => {
    const { user } = portal({ routes: { 'POST /v1/issued-documents': (r) => ok({ id: 'd1', docType: 'TAX_INVOICE', number: 1, displayNumber: '1', currency: (r.body as { currency: string }).currency, documentDate: '2026-12-19', fx, vatTreatment: 'STANDARD', allocationSource: null, lines: [] }, 201) } });
    const drawer = await openNew(user);
    await fill(user, drawer);
    await user.selectOptions(await drawer.findByTestId('issue-currency-lines'), 'USD');
    await drawer.findByTestId('issue-shekel');
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.objectContaining({ currency_kind: 'foreign', currency_chosen: true })));
  });
});

describe('one locked-currency line per source (MUT-1955 follow-up, Basel 2026-12-19)', () => {
  const sources = ['income', 'owed', 'original', 'quote'] as const;
  it.each(['ar', 'en', 'he'] as const)('%s: every source has its own label and its own tip, and no two tips match', async (lang) => {
    const json = (await import(`../../i18n/${lang}.json`)).default as { hosted: { issue: { currency: { locked: Record<string, string>; lockedTip: Record<string, string> } } } };
    const { locked, lockedTip } = json.hosted.issue.currency;
    for (const source of sources) {
      expect(locked[source]).toBeTruthy();
      expect(lockedTip[source]).toBeTruthy();
    }
    expect(new Set(sources.map((x) => lockedTip[x])).size).toBe(sources.length);
  });
});
