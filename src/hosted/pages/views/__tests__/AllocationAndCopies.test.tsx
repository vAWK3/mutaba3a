import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

const submitted: string[] = [];
vi.mock('../../../data/periodDownload', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../data/periodDownload')>()), submitDownload: (ticket: string) => submitted.push(ticket) }));
vi.mock('../../../components/PdfPages', () => ({ PdfPages: () => <div data-testid="pdf-pages" /> }));

/** MUT-2799, MUT-2800: allocation numbers added after issuing, and the Copy / Certified copy choice. */
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: true } } as never);
const meWith = ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', 'document_actions'] } }))(me([OWN]));
const id = (n: number) => `9c000000-0000-4000-8000-${String(n).padStart(12, '0')}`;
const doc = (n: number, over: Record<string, unknown> = {}) => ({
  id: id(n), docType: 'TAX_INVOICE', number: n, displayNumber: String(n), documentDate: '2026-12-22', issuedAt: '2026-12-22T10:00:00Z', currency: 'ILS', customer: { name: `Client ${n}` }, lines: [], gross: '9263.00', subtotal: '7850.00', vat: '1413.00', net: '7850.00', discount: '0.00',
  receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: false, settled: '9263.00', settlement: 'PAID', outstanding: '0.00', dueDate: null, overdue: false, delivery: { state: 'SHARED', at: '2026-12-23T10:00:00Z', channel: 'SHARE', to: null, emailState: null }, ...over,
});
const item = (n: number) => ({ id: id(n), docType: 'TAX_INVOICE', number: n, documentDate: '2026-12-22', customerName: `Client ${n}`, customerTaxId: '514244511', currency: 'ILS', net: '7850.00', vat: '1413.00', gross: '9263.00' });
const check = (over: Record<string, unknown> = {}) => ({ count: 1, copies: { original: 0, given: 1, givenAt: '2026-12-28T09:00:00Z', choices: ['COPY', 'CERTIFIED_COPY'] }, allocation: null, ...over });
const lacking = (n: number) => ({ items: [item(n)], total: 4, requestUrl: 'https://tax.example.test/allocation' });

function setup(path: string, extra: Record<string, Handler> = {}) {
  const stub = stubApi({
    'GET /v1/me': () => ok(meWith),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', version: 1 }),
    'GET /v1/issued-documents': () => ok({ items: [doc(1), doc(2)], nextCursor: null }),
    'GET /v1/issued-documents/counts': () => ok({ all: 2, unpaid: 0, overdue: 0, paid: 2, cancelled: 0, notSent: 0, months: [{ month: '2026-12', count: 2 }] }),
    [`GET /v1/issued-documents/${id(1)}`]: () => ok(doc(1)),
    [`POST /v1/issued-documents/${id(1)}/pdf`]: () => new Response(new Blob(['%PDF']), { status: 200, headers: { 'content-type': 'application/pdf', 'x-document-mark': 'COPY' } }),
    ...extra,
  });
  return { stub, ...renderPortal(`/p/${ORG_A}${path}`) };
}

const posted = (stub: ReturnType<typeof stubApi>, path: string) => stub.calls.find((c) => c.method === 'POST' && c.url.pathname === path);

beforeEach(() => {
  submitted.length = 0;
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  URL.createObjectURL = vi.fn(() => 'blob:x');
  URL.revokeObjectURL = vi.fn();
});
afterEach(() => {
  localStorage.clear();
  sessionStorage.clear();
});

const page = `/documents/issued/${id(1)}`;

describe('the copy choice on a document (MUT-2800)', () => {
  it('asks Copy or Certified copy once the original has gone out, and downloads what was picked', async () => {
    const { stub, user } = setup(page, { 'POST /v1/issued-documents/download-check': () => ok(check()) });
    const main = await screen.findByTestId('issued-main-action');
    await waitFor(() => expect(main).toHaveAttribute('aria-haspopup', 'menu'));
    await user.click(main);
    const menu = await screen.findByTestId('copy-choice');
    expect(menu).toHaveTextContent('Original given');
    expect(menu).toHaveTextContent('Dec 28, 2026');
    await user.click(within(menu).getByTestId('copy-choice-certified'));
    await waitFor(() => expect(posted(stub, `/v1/issued-documents/${id(1)}/pdf`)).toBeDefined());
    expect(posted(stub, `/v1/issued-documents/${id(1)}/pdf`)!.body).toEqual({ channel: 'DOWNLOAD', mark: 'CERTIFIED_COPY' });
  });

  it('says Download the original, asking nothing, while it has never gone out', async () => {
    const { stub, user } = setup(page, { 'POST /v1/issued-documents/download-check': () => ok(check({ copies: { original: 1, given: 0, givenAt: null, choices: [] }, allocation: { items: [], total: 0, requestUrl: null } })) });
    const main = await screen.findByTestId('issued-main-action');
    await waitFor(() => expect(main).toHaveTextContent('Download the original'));
    await user.click(main);
    await waitFor(() => expect(posted(stub, `/v1/issued-documents/${id(1)}/pdf`)).toBeDefined());
    expect(screen.queryByTestId('copy-choice')).toBeNull();
    expect(posted(stub, `/v1/issued-documents/${id(1)}/pdf`)!.body).toEqual({ channel: 'DOWNLOAD' });
  });
});

describe('a missing allocation number (MUT-2799)', () => {
  const noCopies = { copies: { original: 1, given: 0, givenAt: null, choices: [] } };

  it('shows the notice before a download, and Download anyway goes on', async () => {
    const { stub, user } = setup(page, { 'POST /v1/issued-documents/download-check': () => ok(check({ ...noCopies, allocation: lacking(1) })) });
    await user.click(await screen.findByTestId('issued-main-action'));
    expect(await screen.findByText('No allocation number · 1 of 1')).toBeInTheDocument();
    expect(posted(stub, `/v1/issued-documents/${id(1)}/pdf`)).toBeUndefined();
    await user.click(screen.getByRole('button', { name: 'Download anyway' }));
    await waitFor(() => expect(posted(stub, `/v1/issued-documents/${id(1)}/pdf`)).toBeDefined());
  });

  it('MUT-2799: Send from a document with no allocation number shows the notice and sends nothing until Send anyway', async () => {
    const sendable = { ...meWith, user: { ...meWith.user, features: [...meWith.user.features, 'document_send'] } };
    const { stub, user } = setup(page, {
      'GET /v1/me': () => ok(sendable),
      [`GET /v1/issued-documents/${id(1)}`]: () => ok(doc(1, { delivery: { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null } })),
      'POST /v1/issued-documents/download-check': () => ok(check({ ...noCopies, allocation: lacking(1) })),
    });
    const main = await screen.findByTestId('issued-main-action');
    await waitFor(() => expect(main).toHaveTextContent('Send'));
    await user.click(main);
    expect(await screen.findByText('No allocation number · 1 of 1')).toBeInTheDocument();
    expect(screen.queryByRole('dialog', { name: 'Send by email' })).toBeNull();
    const sent = () => stub.calls.filter((c) => c.method === 'POST' && c.url.pathname.startsWith(`/v1/issued-documents/${id(1)}/`));
    expect(sent()).toEqual([]);
    await user.click(screen.getByRole('button', { name: 'Send anyway' }));
    expect(await screen.findByRole('dialog', { name: 'Send by email' })).toBeInTheDocument();
    expect(screen.queryByText('No allocation number · 1 of 1')).toBeNull();
    expect(sent()).toEqual([]);
  });

  it('records a number from the document: nine digits, then Saved', async () => {
    const { stub, user } = setup(page, {
      [`GET /v1/issued-documents/${id(1)}`]: () => ok(doc(1, { allocationNumberMissing: true })),
      'GET /v1/issued-documents/without-allocation': () => ok({ available: true, ...lacking(1) }),
      [`POST /v1/issued-documents/${id(1)}/allocation-number`]: () => ok({ allocationNumber: '123456789', remaining: 3 }),
    });
    await user.click(await screen.findByTestId('issued-add-number'));
    const form = await screen.findByTestId('allocation-form');
    expect(form).toHaveTextContent('514244511');
    expect(form).toHaveTextContent('Dec 22, 2026');
    expect(within(form).getByTestId('allocation-link')).toHaveAttribute('href', 'https://tax.example.test/allocation');
    await user.type(within(form).getByTestId('allocation-input'), '1234');
    await user.click(screen.getByTestId('allocation-save'));
    expect(within(form).getByRole('alert')).toHaveTextContent('An allocation number is 9 digits.');
    expect(posted(stub, `/v1/issued-documents/${id(1)}/allocation-number`)).toBeUndefined();
    await user.type(within(form).getByTestId('allocation-input'), '56789');
    await user.click(screen.getByTestId('allocation-save'));
    await waitFor(() => expect(posted(stub, `/v1/issued-documents/${id(1)}/allocation-number`)!.body).toEqual({ allocationNumber: '123456789' }));
    await waitFor(() => expect(screen.queryByTestId('allocation-form')).toBeNull());
  });
});

describe('several documents at once', () => {
  const list = '/owed?view=documents';

  it('asks the choice, then the notice, then mints the zip with the mark', async () => {
    const { stub, user } = setup(list, {
      'POST /v1/issued-documents/download-check': () => ok({ count: 2, copies: { original: 1, given: 1, givenAt: '2026-12-28T09:00:00Z', choices: ['COPY', 'CERTIFIED_COPY'] }, allocation: lacking(1) }),
      'POST /v1/issued-documents/zip-ticket': () => ok({ ticket: 'tkt', expiresAt: '2026-12-30T10:02:00Z', count: 2 }),
    });
    await user.click(await screen.findByTestId('issued-check-all'));
    await waitFor(() => expect(screen.getByTestId('issued-download')).toHaveAttribute('aria-haspopup', 'menu'));
    await user.click(screen.getByTestId('issued-download'));
    const menu = await screen.findByTestId('copy-choice');
    expect(menu).toHaveTextContent('Original · 1');
    expect(menu).toHaveTextContent('Original given · 1');
    await user.click(within(menu).getByTestId('copy-choice-copy'));
    expect(await screen.findByText('No allocation number · 1 of 2')).toBeInTheDocument();
    expect(screen.getByTestId('allocation-add')).toHaveTextContent('Add number');
    await user.click(screen.getByTestId('allocation-anyway'));
    await waitFor(() => expect(submitted).toEqual(['tkt']));
    expect(posted(stub, '/v1/issued-documents/zip-ticket')!.body).toMatchObject({ ids: [id(1), id(2)], mark: 'COPY' });
  });

  it('a check that fails holds nothing back', async () => {
    const { user } = setup(list, { 'POST /v1/issued-documents/zip-ticket': () => ok({ ticket: 'tkt', expiresAt: '2026-12-30T10:02:00Z', count: 2 }) });
    await user.click(await screen.findByTestId('issued-check-all'));
    await user.click(screen.getByTestId('issued-download'));
    await waitFor(() => expect(submitted).toEqual(['tkt']));
  });
});
