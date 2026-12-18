import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, ok, me, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} data-testid="pdf-pages" /> }));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/** MUT-2214 (MUT-2010): the owner's side of a quote's acceptance: Share link, Mark as accepted, the Accepted chip and its Undo. */
const QUOTE = '9c000000-0000-4000-8000-000000000007';
const CLIENT = 'c1111111-1111-4111-8111-111111111111';
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, issuesInvoicesElsewhere: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } });
const meWith = (features: string[]) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', 'document_actions', ...features] } }))(me([OWN]));
const SETUP = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'LICENSED', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const rulesWith = (issues: string[], quoteTargets: string[]) => ({
  country: 'IL',
  live: true,
  rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' },
    languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 },
    vat: { perLineExemption: true },
    documentTypes: [
      { type: 'TAX_INVOICE', vatBearing: true, takesPayment: false, hasDueDate: true, hasValidUntil: false, needsCustomer: true },
      { type: 'QUOTE', vatBearing: true, takesPayment: false, hasDueDate: false, hasValidUntil: true, needsCustomer: true },
    ],
    dealerTypes: [{ value: 'LICENSED', labelKey: 'IL.LICENSED', issues, exemptFromVat: false, defaultType: 'TAX_INVOICE', entryTypes: { owed: [], received: [] }, quoteTargets }],
    clearance: null,
    vatTreatments: [{ value: 'STANDARD', legendKey: null }],
  },
});
const RULES = rulesWith(['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT', 'RECEIPT', 'QUOTE'], ['TAX_INVOICE', 'PAYMENT_REQUEST', 'TAX_INVOICE_RECEIPT']);

const quoteDoc = (facts: Record<string, unknown> = {}, o: Record<string, unknown> = {}) => ({
  id: QUOTE, docType: 'QUOTE', number: 7, displayNumber: 'QT-0007', documentDate: '2026-12-10', issuedAt: '2026-12-10T10:00:00Z', currency: 'ILS',
  customer: { name: 'Al-Nour Development' }, customerId: CLIENT, lines: [{ index: 0, description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '4000.00', discount: '0.00', net: '4000.00', pricesIncludeVat: false, vatRateBasisPoints: 1800, vat: '720.00' }],
  gross: '12390.00', subtotal: '10500.00', vat: '1890.00', net: '10500.00', discount: '0.00', pricesIncludeVat: false,
  receivableId: null, allocationNumber: null, paymentRequest: null, settled: null, settlement: null, outstanding: null, dueDate: null, overdue: false,
  delivery: { state: 'SHARED', at: '2026-12-10T14:40:00Z', channel: 'SHARE', to: null }, validUntil: '2027-01-09', fromQuote: null,
  quote: { status: 'OPEN', expired: false, validUntil: '2027-01-09', quoted: '12390.00', converted: '0.00', remaining: '12390.00', conversions: [], cancellation: null, ...facts },
  ...o,
});

const ACCEPTANCE = { name: 'Dana Levi', at: '2026-12-15T09:30:00Z', on: '2026-12-15', source: 'CUSTOMER' };
function portal(doc: Record<string, unknown>, extra: Record<string, Handler> = {}, features: string[] = ['quotes', 'quote_accept']) {
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(meWith(features)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/rules': () => ok(RULES),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    [`GET /v1/issued-documents/${QUOTE}`]: () => ok(doc),
    ...extra,
  };
  const api = stubApi(routes);
  return { ...renderPortal(`/p/${ORG_A}/documents/issued/${QUOTE}`), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => localStorage.clear());

describe('a quote’s acceptance, owner side (MUT-2214)', () => {
  it('Share link makes the link once and offers copy, WhatsApp and mail', async () => {
    const { user } = portal(quoteDoc({}, {}), { [`POST /v1/issued-documents/${QUOTE}/accept-link`]: () => ok({ id: 'l1', url: 'https://app.example.com/q#tok', createdAt: '2026-12-18T10:00:00Z', openCount: 0, lastOpenedAt: null }, 201) });
    await user.click(await screen.findByTestId('quote-share-link'));
    expect(await screen.findByText('https://app.example.com/q#tok')).toBeInTheDocument();
    expect(screen.getByTestId('quote-share-whatsapp')).toHaveAttribute('href', expect.stringContaining('wa.me/?text=' + encodeURIComponent('Quote QT-0007: https://app.example.com/q#tok')));
    expect(screen.getByTestId('quote-share-mail').getAttribute('href')).toMatch(/^mailto:\?subject=/);
    expect(trackPortal).toHaveBeenCalledWith('quote_link_created', { first: true });
  });

  it('Mark as accepted sends the name and the day, then the page reads Accepted', async () => {
    let accepted = false;
    const { user, api } = portal(quoteDoc(), {
      [`GET /v1/issued-documents/${QUOTE}`]: () => ok(accepted ? quoteDoc({}, { acceptance: { ...ACCEPTANCE, source: 'OWNER' } }) : quoteDoc()),
      [`POST /v1/issued-documents/${QUOTE}/acceptance`]: () => {
        accepted = true;
        return ok({ ...ACCEPTANCE, source: 'OWNER' }, 201);
      },
    });
    await user.click(await screen.findByTestId('quote-mark-accepted'));
    await user.type(screen.getByLabelText('Name'), 'Dana Levi');
    await user.click(screen.getByTestId('quote-mark-save'));
    await waitFor(() => expect(api.calls.find((c) => c.url.pathname.endsWith('/acceptance'))?.body).toMatchObject({ name: 'Dana Levi' }));
    expect(await screen.findByTestId('quote-accepted-chip')).toHaveTextContent('Accepted');
    expect(trackPortal).toHaveBeenCalledWith('quote_marked_accepted', {});
    expect(screen.getByTestId('quote-unmark')).toBeInTheDocument();
  });

  it('an acceptance on the link shows the chip with the name and the day, and no Undo', async () => {
    portal(quoteDoc({}, { acceptance: ACCEPTANCE }));
    const line = await screen.findByTestId('quote-accepted');
    expect(line).toHaveTextContent('Accepted');
    expect(line).toHaveTextContent('Dana Levi');
    expect(screen.queryByTestId('quote-unmark')).toBeNull();
    expect(screen.queryByTestId('quote-share-link')).toBeNull();
  });

  it('offers nothing while quote_accept is off', async () => {
    portal(quoteDoc(), {}, ['quotes']);
    await screen.findByTestId('issued-status-line');
    expect(screen.queryByTestId('quote-accept-block')).toBeNull();
  });

  it('a cancelled quote offers neither', async () => {
    portal(quoteDoc({ status: 'CANCELLED' }));
    await screen.findByTestId('issued-status-line');
    expect(screen.queryByTestId('quote-accept-block')).toBeNull();
  });
});
