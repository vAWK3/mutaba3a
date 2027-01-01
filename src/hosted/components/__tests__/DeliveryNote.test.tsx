import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../api/client';

/**
 * MUT-2171 (epic MUT-2133, Basel's pick C): the delivery note in the portal. The server's `offer` decides where the type sits
 * (chip, behind More types, gone); the Document types switch writes the owner's choice; the note's own body, prefill and
 * request; and the events. The client holds no inference.
 */
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../analytics/portalAnalytics')>()), trackPortal }));

type Offer = 'CHIP' | 'MORE' | 'HIDDEN';
const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'LICENSED', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const ACME = { id: 'c1111111-1111-4111-8111-111111111111', name: 'Acme', address: 'Wadi Rd 4', version: 3 };
const settings = (offer: Offer, source: 'INFERRED' | 'PERSON' = 'INFERRED') => [{ type: 'DELIVERY_NOTE', enabled: offer !== 'HIDDEN', source, offer }];
const rules = (offer: Offer | null) => ({
  country: 'IL', live: true, rulesVersion: '1',
  rules: {
    currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' }, languages: { available: ['he', 'ar', 'en'], default: 'he' },
    taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 }, vat: { perLineExemption: true },
    documentTypes: [{ type: 'DELIVERY_NOTE', vatBearing: false, takesPayment: false, hasDueDate: false, hasValidUntil: false, needsCustomer: true, pricesOptional: true, hasUnit: true, hasExitTime: true }],
    dealerTypes: [{ value: 'LICENSED', labelKey: 'IL.LICENSED', issues: ['TAX_INVOICE', 'RECEIPT', ...(offer && offer !== 'HIDDEN' ? ['DELIVERY_NOTE'] : [])], exemptFromVat: false, defaultType: 'TAX_INVOICE', entryTypes: { owed: [], received: [] }, quoteTargets: [] }],
    clearance: null, vatTreatments: [{ value: 'STANDARD', legendKey: null }],
    ...(offer ? { documentTypeSettings: settings(offer) } : {}),
  },
});

function portal(options: { offer?: Offer | null; path?: string; owned?: boolean; routes?: Record<string, Handler> } = {}) {
  const offer = options.offer === undefined ? 'CHIP' : options.offer;
  const shop: HostedProfile = { ...profile({ writerOfRecord: null, owned: options.owned ?? true, type: 'BUSINESS', issuesInvoicesElsewhere: false, isPersonalDefault: false, version: 4 }) };
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'issue_first'];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/settings': () => ok({ counters: [{ docType: 'DELIVERY_NOTE', start: 1, next: 7, hasDocuments: true }] }),
    'GET /v1/issuing/rules': () => ok(rules(offer)),
    'GET /v1/issuing/type-suggestion': () => ok({ docType: 'TAX_INVOICE', source: 'DEFAULT' }),
    'GET /v1/customers': () => ok({ items: [ACME], nextCursor: null }),
    [`GET /v1/customers/${ACME.id}`]: () => ok(ACME),
    'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null }),
    'POST /v1/issued-documents': (r) => ok({ id: 'doc-1', ...(r.body as object), allocationSource: null }, 201),
    'PATCH /v1/issuing/settings': () => ok({ counters: [], documentTypeSettings: settings('CHIP', 'PERSON') }),
    ...options.routes,
  });
  return { ...renderPortal(options.path ?? `/p/${ORG_A}/owed`), api };
}
const chips = (drawer: ReturnType<typeof within>) => drawer.getAllByRole('radio').map((r) => r.textContent);
const openDrawer = async (user: ReturnType<typeof renderPortal>['user']) => {
  await user.click(await screen.findByRole('button', { name: 'Issue document' }));
  return within(await screen.findByRole('dialog', { name: 'Issue a document' }));
};
const pickAcme = async (user: ReturnType<typeof renderPortal>['user'], drawer: ReturnType<typeof within>) => {
  const field = drawer.getByLabelText('Client');
  await user.type(field, 'Acme');
  await user.click(await drawer.findByRole('option', { name: /Acme/ }));
};

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('the issue drawer by the server\'s offer (S1 to S5)', () => {
  it('CHIP: the delivery note is the last chip and there is no More types', async () => {
    const { user } = portal({ offer: 'CHIP' });
    const drawer = await openDrawer(user);
    await waitFor(() => expect(chips(drawer)).toEqual(['Tax invoice', 'Receipt', 'Delivery note']));
    expect(drawer.queryByRole('button', { name: 'More types' })).not.toBeInTheDocument();
  });

  it('MORE: More types sits outside the radiogroup, turns into the chip unselected with focus on it, and counts once', async () => {
    const { user } = portal({ offer: 'MORE' });
    const drawer = await openDrawer(user);
    await waitFor(() => expect(chips(drawer)).toEqual(['Tax invoice', 'Receipt']));
    const more = drawer.getByRole('button', { name: 'More types' });
    expect(drawer.getByRole('radiogroup').contains(more)).toBe(false);
    await user.click(more);
    await waitFor(() => expect(chips(drawer)).toEqual(['Tax invoice', 'Receipt', 'Delivery note']));
    expect(drawer.queryByRole('button', { name: 'More types' })).not.toBeInTheDocument();
    const note = drawer.getByRole('radio', { name: 'Delivery note' });
    expect(note).toHaveAttribute('aria-checked', 'false');
    await waitFor(() => expect(note).toHaveFocus());
    expect(trackPortal.mock.calls.filter((c) => (c as unknown[])[0] === 'issue_more_types_opened')).toEqual([['issue_more_types_opened', { from: 'income_header' }]]);
  });

  it('HIDDEN: neither the chip nor More types', async () => {
    const { user } = portal({ offer: 'HIDDEN' });
    const drawer = await openDrawer(user);
    await waitFor(() => expect(chips(drawer)).toEqual(['Tax invoice', 'Receipt']));
    expect(drawer.queryByRole('button', { name: 'More types' })).not.toBeInTheDocument();
    expect(drawer.queryByRole('radio', { name: 'Delivery note' })).not.toBeInTheDocument();
  });

  it('the feature off (no settings): today\'s chips', async () => {
    const { user } = portal({ offer: null });
    const drawer = await openDrawer(user);
    await waitFor(() => expect(chips(drawer)).toEqual(['Tax invoice', 'Receipt']));
  });
});

describe('the delivery note\'s body and request', () => {
  it('closed while the address is still being saved: nothing is issued afterwards (MUT-2829)', async () => {
    let give: (r: Response) => void = () => undefined;
    const saved = new Promise<Response>((resolve) => (give = resolve));
    const { user, api } = portal({ routes: { [`PATCH /v1/customers/${ACME.id}`]: () => saved as never } });
    const drawer = await openDrawer(user);
    await user.click(await drawer.findByRole('radio', { name: 'Delivery note' }));
    await pickAcme(user, drawer);
    const address = await drawer.findByLabelText('Address');
    await waitFor(() => expect(address).toHaveValue('Wadi Rd 4'));
    await user.clear(address);
    await user.type(address, 'Wadi Rd 5');
    await user.type(drawer.getByLabelText('Description'), 'Sheep');
    const quantity = drawer.getByLabelText(/^Quantity/);
    await user.clear(quantity);
    await user.type(quantity, '12');
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'PATCH')).toBe(true));
    await user.click(drawer.getByRole('button', { name: 'Close' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    give(ok({ ...ACME, address: 'Wadi Rd 5', version: 4 }));
    await new Promise((resolve) => setTimeout(resolve, 100));
    expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toHaveLength(0);
  });

  it('replaces payment, VAT and due date with address, date, exit time and lines with a unit; issues without prices', async () => {
    const { user, api } = portal({ offer: 'CHIP' });
    const drawer = await openDrawer(user);
    await pickAcme(user, drawer);
    await user.click(await drawer.findByRole('radio', { name: 'Delivery note' }));
    const fields = await drawer.findByTestId('delivery-note-fields');
    await waitFor(() => expect(within(fields).getByLabelText('Address')).toHaveValue('Wadi Rd 4'));
    expect((within(fields).getByLabelText('Exit time') as HTMLInputElement).value).toMatch(/^([01]\d|2[0-3]):[0-5]\d$/);
    expect(drawer.queryByTestId('issue-totals')).not.toBeInTheDocument();
    expect(drawer.queryByLabelText('Due date')).not.toBeInTheDocument();
    expect(drawer.queryByText('Payment')).not.toBeInTheDocument();
    // a quantity of zero is an inline error, the form is not sent
    await user.type(within(fields).getByLabelText('Description'), 'Awassi sheep');
    await user.type(within(fields).getByLabelText(/^Quantity/), '0');
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await within(fields).findByText('Enter a quantity above zero.')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toHaveLength(0);
    const quantity = within(fields).getByLabelText(/^Quantity/);
    await user.clear(quantity);
    await user.type(quantity, '12');
    await user.type(within(fields).getByLabelText('Unit'), 'head');
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toHaveLength(1));
    const sent = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')!.body as { docType: string; exitTime: string; lines: Array<Record<string, unknown>>; dueDate?: string; payment?: unknown };
    expect(sent.docType).toBe('DELIVERY_NOTE');
    expect(sent.exitTime).toMatch(/^\d\d:\d\d$/);
    expect(sent.lines).toEqual([{ description: 'Awassi sheep', kind: 'GOODS', quantity: '12', unit: 'head' }]);
    expect(sent.dueDate).toBeUndefined();
    expect(sent.payment).toBeUndefined();
    await waitFor(() =>
      expect(trackPortal).toHaveBeenCalledWith('document_issued', expect.objectContaining({ doc_type: 'delivery_note', prices_shown: false, lines_prefilled: false, lines_edited: true, lines_count: 1, unit_kind: 'head', type_offer: 'chip' })),
    );
  });

  it('Add prices adds Price and a total with no VAT row; Remove prices takes them away', async () => {
    const { user } = portal({ offer: 'CHIP' });
    const drawer = await openDrawer(user);
    await pickAcme(user, drawer);
    await user.click(await drawer.findByRole('radio', { name: 'Delivery note' }));
    expect(drawer.queryByLabelText('Price')).not.toBeInTheDocument();
    await user.click(await drawer.findByRole('button', { name: 'Add prices' }));
    expect(drawer.getByLabelText('Price')).toBeInTheDocument();
    const total = drawer.getByTestId('delivery-note-total');
    expect(within(total).queryByText(/VAT/)).not.toBeInTheDocument();
    await user.click(drawer.getByRole('button', { name: 'Remove prices' }));
    expect(drawer.queryByLabelText('Price')).not.toBeInTheDocument();
  });

  it.each(['JOD', 'KWD'])('MUT-2821: a %s note takes a price with three decimals and sends it as typed', async (currency) => {
    const base = rules('CHIP');
    const { user, api } = portal({
      offer: 'CHIP',
      routes: {
        'GET /v1/issuing/rules': () => ok({ ...base, rules: { ...base.rules, currency: { ...base.rules.currency, issuing: ['ILS', currency], foreign: [currency] } } }),
        // A document in another currency waits for the server's rate.
        'POST /v1/issued-documents/preview': () => ok({ lines: [], totals: {}, allocation: null, gross: '3.750', fx: { baseCurrency: 'ILS', rate: '5.00000000', rateDate: '2026-11-06', source: 'BOI', proposed: null, netBase: '18.75', vatBase: '0.00', grossBase: '18.75' } }),
      },
    });
    const drawer = await openDrawer(user);
    await pickAcme(user, drawer);
    await user.selectOptions(await drawer.findByTestId('issue-currency-lines'), currency);
    await user.click(drawer.getByRole('radio', { name: 'Delivery note' }));
    await user.click(await drawer.findByRole('button', { name: 'Add prices' }));
    await user.type(drawer.getByLabelText('Description'), 'Bread');
    await user.type(drawer.getByLabelText(/^Quantity/), '3');
    await user.type(drawer.getByLabelText('Price'), '1.250');
    expect(drawer.getByTestId('delivery-note-total')).toHaveTextContent('3.750');
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')?.body).toMatchObject({ currency, lines: [{ quantity: '3', unitPrice: '1.250' }] }));
  });

  it('MUT-2821: a shekel note still refuses a third decimal', async () => {
    const { user, api } = portal({ offer: 'CHIP' });
    const drawer = await openDrawer(user);
    await pickAcme(user, drawer);
    await user.click(await drawer.findByRole('radio', { name: 'Delivery note' }));
    await user.click(await drawer.findByRole('button', { name: 'Add prices' }));
    await user.type(drawer.getByLabelText('Description'), 'Bread');
    await user.type(drawer.getByLabelText(/^Quantity/), '3');
    await user.type(drawer.getByLabelText('Price'), '1.255');
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByText('Enter a number.')).toBeInTheDocument();
    expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname === '/v1/issued-documents')).toHaveLength(0);
  });

  it('starts from the customer\'s last note when the server sends its lines, with the suggested mark on the heading', async () => {
    const { user } = portal({
      offer: 'CHIP',
      routes: {
        'GET /v1/issuing/type-suggestion': () =>
          ok({ docType: 'DELIVERY_NOTE', source: 'LAST_TO_CLIENT', prefill: { fromDocumentId: 'd0', pricesShown: false, lines: [{ description: 'Awassi sheep', kind: 'GOODS', quantity: '12', unit: 'head', unitPrice: null }] } }),
      },
    });
    const drawer = await openDrawer(user);
    await pickAcme(user, drawer);
    const fields = await drawer.findByTestId('delivery-note-fields');
    expect(within(fields).getByLabelText('Description')).toHaveValue('Awassi sheep');
    expect(within(fields).getByLabelText(/^Quantity/)).toHaveValue('12');
    expect(within(fields).getByTestId('delivery-note-from-last')).toBeInTheDocument();
    // the person's own edit wins for good: counted as edited, not prefilled
    await user.type(within(fields).getByLabelText('Description'), '!');
    expect(within(fields).getByLabelText('Description')).toHaveValue('Awassi sheep!');
  });

  it('shows the number in the footer', async () => {
    const { user } = portal({ offer: 'CHIP' });
    const drawer = await openDrawer(user);
    await pickAcme(user, drawer);
    await user.click(await drawer.findByRole('radio', { name: 'Delivery note' }));
    expect(await drawer.findByTestId('delivery-note-number')).toHaveTextContent('No. 7');
    expect(drawer.queryByTestId('delivery-note-number-change')).not.toBeInTheDocument();
  });

  it('a refused issue shows the banner at the top, never a toast', async () => {
    const { user } = portal({ offer: 'CHIP', routes: { 'POST /v1/issued-documents': () => fail(422, 'VALIDATION_FAILED', { reason: 'DOCUMENT_TYPE_OFF' }) } });
    const drawer = await openDrawer(user);
    await pickAcme(user, drawer);
    await user.click(await drawer.findByRole('radio', { name: 'Delivery note' }));
    await user.type(drawer.getByLabelText('Description'), 'Feed');
    await user.type(drawer.getByLabelText(/^Quantity/), '3');
    await user.click(drawer.getByTestId('issue-submit'));
    expect(await drawer.findByText("The delivery note wasn’t issued. Nothing changed.")).toBeInTheDocument();
    expect(drawer.getByRole('button', { name: 'Try again' })).toBeInTheDocument();
  });
});

describe('Document types in Profile settings › Invoicing', () => {
  const PATH = `/p/${ORG_A}/you/invoicing`;

  it('shows one switch per row with the server\'s value, no explainer', async () => {
    portal({ offer: 'MORE', path: PATH });
    const group = await screen.findByRole('region', { name: 'Document types' });
    const toggle = within(group).getByRole('switch', { name: 'Delivery notes' });
    expect(toggle).toHaveAttribute('aria-checked', 'true');
  });

  it('is absent with the feature off', async () => {
    portal({ offer: null, path: PATH });
    await screen.findByRole('region', { name: 'Invoices' });
    expect(screen.queryByRole('region', { name: 'Document types' })).not.toBeInTheDocument();
  });

  it('the owner turns it off: PATCH { documentTypes: { DELIVERY_NOTE: false } }, the rules are read again, the event is counted', async () => {
    const { user, api } = portal({ offer: 'CHIP', path: PATH });
    await user.click(await screen.findByRole('switch', { name: 'Delivery notes' }));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'PATCH' && c.url.pathname === '/v1/issuing/settings')).toHaveLength(1));
    expect(api.calls.find((c) => c.method === 'PATCH' && c.url.pathname === '/v1/issuing/settings')!.body).toEqual({ documentTypes: { DELIVERY_NOTE: false } });
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_types_setting_changed', { doc_type: 'delivery_note', on: false, was_source: 'inferred' }));
    await waitFor(() => expect(api.count('GET /v1/issuing/rules')).toBeGreaterThanOrEqual(2));
  });

  it('a failure returns the server\'s value and says so in place', async () => {
    const { user } = portal({ offer: 'CHIP', path: PATH, routes: { 'PATCH /v1/issuing/settings': () => fail(500, 'INTERNAL') } });
    await user.click(await screen.findByRole('switch', { name: 'Delivery notes' }));
    expect(await screen.findByText('Couldn’t save. Try again.')).toBeInTheDocument();
    expect(screen.getByRole('switch', { name: 'Delivery notes' })).toHaveAttribute('aria-checked', 'true');
    expect(trackPortal).not.toHaveBeenCalledWith('document_types_setting_changed', expect.anything());
  });
});
