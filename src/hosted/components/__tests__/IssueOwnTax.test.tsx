import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { COUNTRY_LAYERS, IN_UK, coreRules } from '../../__tests__/countryFixtures';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-2420 (ADR-785, wireframe 3A): an invoice from a business that sets its own tax: one rate, changed on a line. */
const CLIENT_ID = 'c1111111-1111-4111-8111-111111111111';
const ENTRY = 'e0000000-0000-4000-8000-000000000001';
const SETUP = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'EE', countryLocked: false, liveJurisdictions: ['IL'] };
const issuer = (tax: object | null) => ({ legalName: 'Studio OÜ', vatId: 'EE1', country: 'EE', dealerType: 'COMPANY', address: 'Pikk 1', city: 'Tallinn', phone: null, email: 'a@b.ee', website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, tax, version: 1 });
const CUSTOMER = { id: CLIENT_ID, name: 'Northwind Labs', version: 3, country: null, taxId: null, kind: 'BUSINESS', vatTreatment: null };

interface PreviewLine {
  unitPrice: string;
  taxRateBasisPoints?: number;
}

function portal(tax: { name: string; rateBasisPoints: number } | null) {
  const m = me([profile({ owned: true, type: 'BUSINESS', writerOfRecord: null, defaultCurrency: 'EUR', jurisdiction: IN_UK })]);
  m.user.features = ['invoicing', 'core_invoicing'];
  m.countryLayers = COUNTRY_LAYERS as typeof m.countryLayers;
  const previews: Array<{ currency?: string; lines: PreviewLine[] }> = [];
  stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(issuer(tax)),
    'GET /v1/issuing/rules': () => ok(coreRules()),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'CUSTOMER' }),
    [`GET /v1/profiles/${ORG_A}/billing-details`]: () => ok({ legalName: 'Studio OÜ', line1: 'Pikk 1', city: 'Tallinn', postalCode: null, country: 'EE', taxNumber: null, confirmedAt: '2026-12-29T10:00:00.000Z', countryLocked: false, version: 1 }),
    'GET /v1/customers': () => ok({ items: [CUSTOMER], nextCursor: null }),
    [`GET /v1/customers/${CLIENT_ID}`]: () => ok(CUSTOMER),
    'GET /v1/documents-due': () => ok({ view: 'to-issue', groups: [{ customerId: CLIENT_ID, items: [{ kind: 'TAX_INVOICE', entry: { kind: 'owed', id: ENTRY, number: 'CHG-1' }, customerId: CLIENT_ID, amount: '100.00', currency: 'EUR', date: '2026-12-11', issuable: true, reason: null, action: 'ISSUE', appliesToDocumentId: null }] }], counts: { total: 1, byKind: { TAX_INVOICE: 1 } } }),
    'GET /v1/documents-due/count': () => ok({ total: 1 }),
    'POST /v1/issued-documents/preview': (r) => {
      const body = r.body as (typeof previews)[number];
      previews.push(body);
      const rate = body.lines[0]?.taxRateBasisPoints ?? tax?.rateBasisPoints ?? 0;
      const vat = `${rate / 100}.00`;
      return ok({ lines: [{ net: '100.00', vat, gross: '100.00', vatRateBasisPoints: rate }], net: '100.00', vat, gross: '100.00', vatRateBasisPoints: rate, fx: null, vatTreatment: 'STANDARD', allocation: null, creditNote: null, warnings: [] });
    },
  });
  return { ...renderPortal(`/p/${ORG_A}/documents/to-issue`), previews };
}

const open = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByTestId(`due-issue-${ENTRY}`));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => vi.unstubAllGlobals());

describe('the business charges a tax', () => {
  it('opens in its own currency and prints its tax by name; a line set to 0 sends that rate', async () => {
    const { user, previews } = portal({ name: 'KM', rateBasisPoints: 2200 });
    const drawer = await open(user);
    expect(await drawer.findByTestId('issue-tax-2200')).toHaveTextContent(/KM\u2069? 22%/);
    expect(previews[0]).toMatchObject({ currency: 'EUR' });
    expect(previews[0]!.lines[0]).not.toHaveProperty('taxRateBasisPoints');
    expect(drawer.queryByText('No tax on this line')).toBeNull();

    await user.click(drawer.getByRole('button', { name: /options/i }));
    const rate = drawer.getByLabelText(/^Rate %/);
    expect(rate).toHaveValue('22');
    await user.clear(rate);
    expect(drawer.getByText('Enter a rate from 0 to 100.')).toBeInTheDocument();
    await user.type(rate, '0');
    await waitFor(() => expect(previews.at(-1)!.lines[0]).toMatchObject({ taxRateBasisPoints: 0 }));
    expect(await drawer.findByTestId('issue-tax-0')).toBeInTheDocument();
    expect(drawer.getByTestId('issue-line-tax-0')).toHaveTextContent(/KM\u2069? 0%/);
  });

  it('says once that the country stays, before the first document', async () => {
    const { user } = portal({ name: 'KM', rateBasisPoints: 2200 });
    const drawer = await open(user);
    expect(await drawer.findByTestId('issue-country-stays')).toHaveTextContent('After this document, the country stays: Estonia');
  });

  it('shows no Israeli wording', async () => {
    const { user } = portal({ name: 'KM', rateBasisPoints: 2200 });
    const drawer = await open(user);
    await drawer.findByTestId('issue-tax-2200');
    expect(screen.getByRole('dialog', { name: 'Issue a document' }).textContent).not.toMatch(/tax invoice|allocation|shekel|VAT/i);
  });
});

it('a business that charges no tax sees no tax row and no rate', async () => {
  const { user, previews } = portal(null);
  const drawer = await open(user);
  await waitFor(() => expect(previews.length).toBeGreaterThan(0));
  await user.click(drawer.getByRole('button', { name: /options/i }));
  expect(drawer.queryByLabelText(/^Rate %/)).toBeNull();
  expect(drawer.queryByTestId('issue-tax-0')).toBeNull();
});
