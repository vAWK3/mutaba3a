import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import type { HostedProfile, IssuingSetup } from '../../../api/client';

/** MUT-2219 (MUT-2008): repeating a document: the To issue rows with Issue and Skip, and the document page's Repeat. */

const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));


const SETUP: IssuingSetup = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'COMPANY', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const CLIENT_ID = 'c1111111-1111-4111-8111-111111111111';
const SCHEDULE = 's1111111-1111-4111-8111-111111111111';
const DOC = '9c000000-0000-4000-8000-000000000021';
const customer = { id: CLIENT_ID, name: 'Northwind Labs', version: 3, country: 'IL', taxId: null, kind: 'BUSINESS', vatTreatment: null };
const repeatItem = (date: string) => ({ kind: 'TAX_INVOICE', entry: { kind: 'repeat', id: SCHEDULE, number: '' }, customerId: CLIENT_ID, amount: '1000.00', currency: 'ILS', date, issuable: true, reason: null, action: 'ISSUE', appliesToDocumentId: null, origin: 'REPEAT', repeat: { scheduleId: SCHEDULE, date, overflow: 0 } });
const dueWith = (items: unknown[]) => ({ view: 'to-issue', groups: [{ customerId: CLIENT_ID, items }], counts: { total: items.length, byKind: { TAX_INVOICE: items.length } } });
const schedule = (over: Record<string, unknown> = {}) => ({ id: SCHEDULE, customerId: CLIENT_ID, docType: 'TAX_INVOICE', currency: 'ILS', language: 'he', customerOrderRef: null, body: { lines: [{ description: 'Hosting', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00' }] }, interval: 1, day: 1, firstDate: '2027-01-01', end: { kind: 'none' }, state: 'ACTIVE', pausedReason: null, due: [], overflow: 0, next: '2027-01-01', version: 1, createdAt: '2026-12-18T10:00:00Z', ...over });
const issued = (over: Record<string, unknown> = {}) => ({
  id: DOC, docType: 'TAX_INVOICE', number: 1048, displayNumber: '1048', documentDate: '2026-12-10', issuedAt: '2026-12-10T10:00:00Z', currency: 'ILS', customer: { name: 'Northwind Labs' }, customerId: CLIENT_ID,
  lines: [{ index: 0, description: 'Hosting', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00', discount: '0.00', net: '1000.00', pricesIncludeVat: false, vatRateBasisPoints: 1800, vat: '180.00' }],
  gross: '1180.00', subtotal: '1000.00', vat: '180.00', net: '1000.00', discount: '0.00', pricesIncludeVat: false, receivableId: null, allocationNumber: null, paymentRequest: null,
  settled: null, settlement: 'OPEN', outstanding: '1180.00', dueDate: '2027-01-10', overdue: false, delivery: { state: 'SHARED', at: '2026-12-10T14:40:00Z', channel: 'SHARE', to: null }, validUntil: null, fromQuote: null, quote: null, ...over,
});

function portal(path: string, routes: Record<string, Handler> = {}, features: string[] = ['repeat_documents']) {
  const shop: HostedProfile = profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', issuesInvoicesElsewhere: false }) as HostedProfile;
  const m = me([shop]);
  m.user.features = [...m.user.features, 'invoicing', 'document_actions', ...features];
  const api = stubApi({
    'GET /v1/me': () => ok(m),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/rules': () => ok({ country: 'IL', live: true, rulesVersion: '1', rules: { currency: { base: 'ILS', issuing: ['ILS'], foreign: [], rateSource: 'BOI' }, languages: { available: ['he', 'ar', 'en'], default: 'he' }, taxId: { scheme: 'IL_TAX_ID', pattern: '^\\d{9}$', maxLength: 9 }, vat: { perLineExemption: true }, documentTypes: [{ type: 'TAX_INVOICE', vatBearing: true, takesPayment: false, hasDueDate: true, needsCustomer: true }], dealerTypes: [], clearance: null, vatTreatments: [{ value: 'STANDARD', legendKey: null }] } }),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'CUSTOMER' }),
    'GET /v1/customers': () => ok({ items: [customer], nextCursor: null }),
    [`GET /v1/customers/${CLIENT_ID}`]: () => ok(customer),
    'GET /v1/documents-due/count': () => ok({ total: 1 }),
    'POST /v1/issued-documents/preview': () => ok({ lines: [{ net: '1000.00', vat: '180.00', gross: '1180.00' }], net: '1000.00', vat: '180.00', gross: '1180.00', vatRateBasisPoints: 1800, fx: null, vatTreatment: 'STANDARD', allocation: null, creditNote: null, warnings: [] }),
    ...routes,
  });
  return { ...renderPortal(path), api };
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('repeat rows in To issue (MUT-2219)', () => {
  const dueRoutes = (items: unknown[], extra: Record<string, Handler> = {}) => ({ 'GET /v1/documents-due': () => ok(dueWith(items)), ...extra });

  it('shows the type, Repeating, the date, Late once it passed, with Issue and Skip and no checkbox', async () => {
    portal(`/p/${ORG_A}/documents/to-issue`, dueRoutes([repeatItem('2026-12-01')]));
    const row = await screen.findByTestId(`due-repeat-${SCHEDULE}-2026-12-01`);
    expect(row).toHaveTextContent('Repeating');
    expect(within(row).getByText('Overdue')).toBeInTheDocument();
    expect(within(row).getByTestId('due-repeat-issue')).toBeInTheDocument();
    expect(within(row).getByTestId('due-repeat-skip')).toBeInTheDocument();
    expect(within(row).queryByRole('checkbox')).toBeNull();
    expect(screen.queryByText('Issue all')).toBeNull();
  });

  it('Issue opens the normal drawer from the schedule start and sends fromRepeat', async () => {
    const posts: Record<string, unknown>[] = [];
    const { user } = portal(
      `/p/${ORG_A}/documents/to-issue`,
      dueRoutes([repeatItem('2026-12-01')], {
        [`GET /v1/repeat-schedules/${SCHEDULE}/issue-start`]: () => ok({ docType: 'TAX_INVOICE', customerId: CLIENT_ID, currency: 'ILS', language: 'he', customerOrderRef: '4500', pricesIncludeVat: false, lines: [{ description: 'Hosting', kind: 'SERVICE', quantity: '1', unitPrice: '1000.00', discount: '' }], fromRepeat: { scheduleId: SCHEDULE, date: '2026-12-01' } }),
        'POST /v1/issued-documents': (r) => {
          posts.push(r.body as Record<string, unknown>);
          return ok(issued());
        },
      }),
    );
    await user.click(await screen.findByTestId('due-repeat-issue'));
    await screen.findByRole('dialog', { name: 'Issue a document' });
    expect(await screen.findByLabelText('Description')).toHaveValue('Hosting');
    await waitFor(() => expect(screen.getByTestId('issue-submit')).toBeEnabled());
    await user.click(screen.getByTestId('issue-submit'));
    await waitFor(() => expect(posts[0]).toMatchObject({ fromRepeat: { scheduleId: SCHEDULE, date: '2026-12-01' }, customerOrderRef: '4500', docType: 'TAX_INVOICE' }));
    expect(posts[0]).not.toHaveProperty('fromEntry');
  });

  it('Skip hides the row with an Undo; Undo brings it back and sends nothing', async () => {
    const skips: unknown[] = [];
    const { user } = portal(`/p/${ORG_A}/documents/to-issue`, dueRoutes([repeatItem('2026-12-01')], { [`POST /v1/repeat-schedules/${SCHEDULE}/skip`]: (r) => { skips.push(r.body); return ok(schedule()); } }));
    await user.click(await screen.findByTestId('due-repeat-skip'));
    expect(await screen.findByText(/skipped/)).toBeInTheDocument();
    expect(screen.queryByTestId('due-repeat-issue')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    expect(await screen.findByTestId('due-repeat-issue')).toBeInTheDocument();
    expect(skips).toEqual([]);
  });
});

describe('Repeat on an issued document (MUT-2219)', () => {
  const docRoutes = (schedules: unknown[], extra: Record<string, Handler> = {}) => ({ [`GET /v1/issued-documents/${DOC}`]: () => ok(issued()), [`GET /v1/issued-documents/${DOC}/repeat`]: () => ok({ schedule: schedules[0] ?? null, issuedFrom: null }), ...extra });

  it('sets a schedule from the document: one summary line, then the create request and the toast', async () => {
    const posts: Record<string, unknown>[] = [];
    const { user } = portal(`/p/${ORG_A}/documents/issued/${DOC}`, docRoutes([], { 'POST /v1/repeat-schedules': (r) => { posts.push(r.body as Record<string, unknown>); return ok(schedule(), 201); } }));
    await user.click(await screen.findByTestId('repeat-open'));
    const drawer = within(await screen.findByRole('dialog', { name: 'Repeat' }));
    expect(drawer.getByTestId('repeat-summary')).toHaveTextContent('Every month, day 1');
    await user.click(drawer.getByTestId('repeat-save'));
    await waitFor(() => expect(posts[0]).toMatchObject({ fromDocumentId: DOC, interval: 1, day: 1, end: { kind: 'none' } }));
    expect(trackPortal).toHaveBeenCalledWith('document_repeat_set', { interval: 1, from: 'document', end: 'none' });
    expect(await screen.findByText(/Repeats every month · next/)).toBeInTheDocument();
  });

  it('offers every 3 months and sends interval 3', async () => {
    const posts: Record<string, unknown>[] = [];
    const { user } = portal(`/p/${ORG_A}/documents/issued/${DOC}`, docRoutes([], { 'POST /v1/repeat-schedules': (r) => { posts.push(r.body as Record<string, unknown>); return ok(schedule({ interval: 3 }), 201); } }));
    await user.click(await screen.findByTestId('repeat-open'));
    const drawer = within(await screen.findByRole('dialog', { name: 'Repeat' }));
    await user.selectOptions(drawer.getByLabelText('Every'), '3');
    expect(drawer.getByTestId('repeat-summary')).toHaveTextContent('Every 3 months');
    await user.click(drawer.getByTestId('repeat-save'));
    await waitFor(() => expect(posts[0]).toMatchObject({ interval: 3 }));
  });

  it('just issued with nothing repeating: offers every month, one tap makes it; Not now counts and hides it', async () => {
    const posts: Record<string, unknown>[] = [];
    const { user } = portal(`/p/${ORG_A}/documents/issued/${DOC}?issued=true`, docRoutes([], { 'POST /v1/repeat-schedules': (r) => { posts.push(r.body as Record<string, unknown>); return ok(schedule(), 201); } }));
    expect(await screen.findByTestId('repeat-offer')).toHaveTextContent(/Issue this to .+ every month\?/);
    await user.click(screen.getByTestId('repeat-offer-yes'));
    await waitFor(() => expect(posts[0]).toMatchObject({ fromDocumentId: DOC, interval: 1, day: 1, end: { kind: 'none' } }));
    expect(trackPortal).toHaveBeenCalledWith('document_repeat_set', { interval: 1, from: 'offer', end: 'none' });
    await waitFor(() => expect(screen.queryByTestId('repeat-offer')).toBeNull());
  });

  it('Not now hides the offer and counts it; no offer when the page was not just issued', async () => {
    const { user } = portal(`/p/${ORG_A}/documents/issued/${DOC}?issued=true`, docRoutes([]));
    await user.click(await screen.findByTestId('repeat-offer-no'));
    expect(trackPortal).toHaveBeenCalledWith('document_repeat_offer_declined', {});
    expect(screen.queryByTestId('repeat-offer')).toBeNull();
  });

  it('no offer on a page opened later', async () => {
    portal(`/p/${ORG_A}/documents/issued/${DOC}`, docRoutes([]));
    await screen.findByTestId('repeat-open');
    expect(screen.queryByTestId('repeat-offer')).toBeNull();
  });

  it('lists the schedule with Pause, Skip next (a date is due) and an in-place End repeat', async () => {
    const calls: string[] = [];
    const { user } = portal(`/p/${ORG_A}/documents/issued/${DOC}`, docRoutes([schedule({ due: ['2026-12-01'], overflow: 1 })], {
      [`POST /v1/repeat-schedules/${SCHEDULE}/pause`]: () => { calls.push('pause'); return ok(schedule({ state: 'PAUSED' })); },
      [`POST /v1/repeat-schedules/${SCHEDULE}/end`]: () => { calls.push('end'); return ok(schedule({ state: 'ENDED' })); },
    }));
    const row = await screen.findByTestId('repeat-schedule');
    expect(row).toHaveTextContent('Repeats every month');
    expect(within(row).getByTestId('repeat-skip-next')).toBeInTheDocument();
    await user.click(within(row).getByTestId('repeat-pause'));
    await waitFor(() => expect(calls).toEqual(['pause']));
    expect(trackPortal).toHaveBeenCalledWith('document_repeat_changed', { change: 'paused' });
    await user.click(within(row).getByTestId('repeat-end'));
    expect(await screen.findByText('End this repeat? 2 in To issue stay.')).toBeInTheDocument();
    await user.click(screen.getAllByRole('button', { name: 'End repeat' }).at(-1)!);
    await waitFor(() => expect(calls).toEqual(['pause', 'end']));
    expect(trackPortal).toHaveBeenCalledWith('document_repeat_changed', { change: 'ended' });
  });

  it('offers nothing for a quote, while the flag is off, or when the server says no', async () => {
    portal(`/p/${ORG_A}/documents/issued/${DOC}`, { [`GET /v1/issued-documents/${DOC}`]: () => ok(issued({ docType: 'QUOTE' })), [`GET /v1/issued-documents/${DOC}/repeat`]: () => ok({ schedule: null, issuedFrom: null }) });
    await screen.findByTestId('issued-status-line');
    expect(screen.queryByTestId('repeat-block')).toBeNull();
  });

  it('is absent while repeat_documents is off', async () => {
    portal(`/p/${ORG_A}/documents/issued/${DOC}`, docRoutes([]), []);
    await screen.findByTestId('issued-status-line');
    expect(screen.queryByTestId('repeat-open')).toBeNull();
  });
});
