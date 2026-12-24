import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { C1, P1, receivable } from '../../__tests__/fixtures';
import { todayInZone } from '../../../format/dates';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} data-testid="pdf-pages" /> }));

/** MUT-1589: the issued document's page, new (DOCUMENT_ACTIONS) and old. */
const DOC = '9c000000-0000-4000-8000-000000000001';
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'linked-or-none', owedNeedsMatter: true } });
const meWith = (features: string[], own = OWN) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', ...features] } }))(me([own]));

/** A due date `n` days before today in the profile's zone (Asia/Jerusalem), so the overdue count never ages. */
const daysAgo = (n: number) => todayInZone('Asia/Jerusalem', new Date(Date.now() - n * 86_400_000));

const document = (o: Record<string, unknown> = {}) => ({
  id: DOC, docType: 'TAX_INVOICE', number: 1047, displayNumber: '1047', documentDate: '2026-11-05', issuedAt: '2026-11-05T10:00:00Z', currency: 'USD',
  customer: { name: 'Acme Ltd' }, lines: [], gross: '1250.00', subtotal: '1250.00', vat: '0.00', net: '1250.00', discount: '0.00',
  receivableId: null, allocationNumber: null, paymentRequest: null, pricesIncludeVat: true,
  settled: '0.00', settlement: 'OPEN', outstanding: '1250.00', dueDate: daysAgo(19), overdue: true,
  delivery: { state: 'SHARED', at: '2026-12-09T12:32:00Z', channel: 'SHARE', to: null }, ...o,
});

function portal(features: string[], doc: Record<string, unknown> = document(), extra: Record<string, Handler> = {}, options: { search?: string; own?: typeof OWN } = {}) {
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(meWith(features, options.own ?? OWN)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok({ issuer: null, logoId: null, numberingAnswered: true, introSeen: true, defaultsSaved: true, missing: [], canIssue: true }),
    'GET /v1/issuer': () => ok({ legalName: 'Studio', vatId: '123456789', dealerType: 'LICENSED', version: 1 }),
    [`GET /v1/issued-documents/${DOC}`]: () => ok(doc),
    ...extra,
  };
  stubApi(routes);
  return renderPortal(`/p/${ORG_A}/documents/issued/${DOC}${options.search ?? ''}`);
}

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));
afterEach(() => localStorage.clear());

describe('IssuedDocumentPage with document_actions on', () => {
  it('shows the state before the PDF, in the document currency', async () => {
    portal(['document_actions']);
    const line = await screen.findByTestId('issued-status-line');
    expect(line).toHaveTextContent('Overdue · 19 days');
    expect(line).toHaveTextContent('Remaining $1,250.00');
    expect(line).toHaveAttribute('role', 'status');
    expect(screen.getByTestId('issued-delivery')).toHaveTextContent('Shared');
    const pdf = screen.getByTestId('pdf-pages');
    expect(line.compareDocumentPosition(pdf) & Node.DOCUMENT_POSITION_FOLLOWING).toBeTruthy();
    expect(screen.getByRole('img', { name: 'Tax invoice 1047 PDF' })).toBeInTheDocument();
  });

  it('has no Not sent row while MTB3A cannot send, and no download hint after issuing', async () => {
    portal(['document_actions'], document({ delivery: { state: 'NOT_SENT', at: null, channel: null, to: null }, settlement: 'PAID', outstanding: '0.00', overdue: false }));
    expect(await screen.findByText('Paid')).toBeInTheDocument();
    expect(screen.queryByTestId('issued-delivery')).toBeNull();
    expect(screen.queryByText('Not sent')).toBeNull();
  });

  it('a credit note shows its chip and no amount owed', async () => {
    portal(['document_actions'], document({ docType: 'CREDIT_NOTE', settlement: null, outstanding: null, dueDate: null, overdue: false }));
    expect(await screen.findByTestId('issued-status')).toHaveTextContent('Credit note');
    expect(screen.queryByTestId('issued-still-owed')).toBeNull();
  });
});

describe('IssuedDocumentPage bar (MUT-1590)', () => {
  it('owed: the main button is Record payment; the menu holds the rest and no old buttons remain', async () => {
    const { user } = portal(['document_actions'], document({ receivableId: 'b1000000-0000-4000-8000-000000000001' }));
    const main = await screen.findByTestId('issued-main-action');
    expect(main).toHaveTextContent('Record payment');
    expect(screen.queryByTestId('issued-download')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const names = within(screen.getByRole('menu')).getAllByRole('menuitem').map((i) => i.textContent);
    expect(names).toEqual(expect.arrayContaining(['View the PDF', 'Download', 'Print', 'Issue a similar document']));
    expect(names).not.toContain('Record payment');
  });

  it('paid: the main button is Download and it is not repeated in the menu', async () => {
    const { user } = portal(['document_actions'], document({ settlement: 'PAID', outstanding: '0.00', overdue: false }));
    expect(await screen.findByTestId('issued-main-action')).toHaveTextContent('Download');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(within(screen.getByRole('menu')).queryByRole('menuitem', { name: 'Download' })).toBeNull();
  });
});

describe('Record payment from the document (MUT-1591)', () => {
  const RECEIVABLE = 'b1000000-0000-4000-8000-000000000001';
  const owed = { ...receivable(RECEIVABLE, C1, P1, '1250.00', 'OPEN'), currency: 'ILS', origin: 'ISSUED_DOCUMENT', originId: DOC };
  const routes = { [`GET /v1/receivables/${RECEIVABLE}`]: () => ok(owed) };

  it('opens the Record payment drawer on the document’s own Owed, amount prefilled with what is owed', async () => {
    const { user } = portal(['document_actions'], document({ currency: 'ILS', receivableId: RECEIVABLE }), routes);
    await user.click(await screen.findByTestId('issued-main-action'));
    expect(await screen.findByLabelText(/Amount/)).toHaveValue('1250.00');
  });

  it('is not offered when the document has no Owed (the main button falls back to Download)', async () => {
    portal(['document_actions'], document({ receivableId: null }));
    expect(await screen.findByTestId('issued-main-action')).toHaveTextContent('Download');
  });
});

describe('IssuedDocumentPage with document_actions off', () => {
  it('keeps today’s page: no status line, no inline PDF', async () => {
    portal([]);
    expect(await screen.findByTestId('issued-doc-title')).toBeInTheDocument();
    await waitFor(() => expect(screen.getByTestId('issued-download')).toBeInTheDocument());
    expect(screen.queryByTestId('issued-status-line')).toBeNull();
    expect(screen.queryByTestId('pdf-pages')).toBeNull();
  });
});

describe('Send from the document (MUT-1411)', () => {
  const CUSTOMER = 'c1000000-0000-4000-8000-000000000001';
  const NOT_SENT = { state: 'NOT_SENT', at: null, channel: null, to: null, emailState: null };
  const sendable = (o: Record<string, unknown> = {}) => document({ customerId: CUSTOMER, delivery: NOT_SENT, settlement: 'OPEN', overdue: false, ...o });
  const customer = { id: CUSTOMER, name: 'Acme Ltd', email: 'rami@example.com', phone: null, version: 1 };

  it('with document_send on and nothing sent, the main button is Send and it opens the drawer prefilled', async () => {
    const { user } = portal(['document_actions', 'document_send'], sendable(), {
      [`GET /v1/customers/${CUSTOMER}`]: () => ok(customer),
      'GET /v1/issuing/document-consents': () => ok({ contacts: [{ contactKind: 'EMAIL', contact: 'rami@example.com', current: { state: 'GIVEN' }, history: [] }] }),
    });
    const main = await screen.findByTestId('issued-main-action');
    expect(main).toHaveTextContent('Send');
    expect(screen.getByTestId('issued-delivery')).toHaveTextContent('Not sent');
    await user.click(main);
    expect(await screen.findByText('rami@example.com', { selector: 'bdi' })).toBeInTheDocument();
  });

  describe('Offer to email after issuing (MUT-1582)', () => {
    const OFFER = { ...OWN, offerSendAfterIssue: true } as typeof OWN;
    const GIVEN = { contacts: [{ contactKind: 'EMAIL', contact: 'rami@example.com', current: { state: 'GIVEN' }, history: [] }] };
    const routes = { [`GET /v1/customers/${CUSTOMER}`]: () => ok(customer), 'GET /v1/issuing/document-consents': () => ok(GIVEN) };
    beforeEach(() => window.sessionStorage.clear());

    it('setting on, arriving from issuing: the Send drawer opens by itself, once; a reload does not open it again', async () => {
      portal(['document_actions', 'document_send'], sendable(), routes, { search: '?issued=true', own: OFFER });
      expect(await screen.findByRole('heading', { name: 'Send by email' })).toBeInTheDocument();
      expect(screen.getByText('rami@example.com', { selector: 'bdi' })).toBeInTheDocument();
    });

    it('closing it sends nothing and the page keeps its main Send; opening the same document again does not reopen it', async () => {
      const { user } = portal(['document_actions', 'document_send'], sendable(), routes, { search: '?issued=true', own: OFFER });
      await user.click(await screen.findByRole('button', { name: 'Close' }));
      await waitFor(() => expect(screen.queryByRole('heading', { name: 'Send by email' })).not.toBeInTheDocument());
      expect(screen.getByTestId('issued-main-action')).toHaveTextContent('Send');
      expect(window.sessionStorage.getItem(`mtb3a.send-after-issue.${DOC}`)).toBe('1');
    });

    it('a reload (the tab already opened it) does not open it again', async () => {
      window.sessionStorage.setItem(`mtb3a.send-after-issue.${DOC}`, '1');
      portal(['document_actions', 'document_send'], sendable(), routes, { search: '?issued=true', own: OFFER });
      await screen.findByTestId('issued-main-action');
      expect(screen.queryByRole('heading', { name: 'Send by email' })).not.toBeInTheDocument();
    });

    it('setting off, or not arriving from issuing, or sending off: no drawer', async () => {
      portal(['document_actions', 'document_send'], sendable(), routes, { search: '?issued=true' });
      await screen.findByTestId('issued-main-action');
      expect(screen.queryByRole('heading', { name: 'Send by email' })).not.toBeInTheDocument();
    });

    it('setting on without DOCUMENT_SEND: no drawer', async () => {
      portal(['document_actions'], sendable(), routes, { search: '?issued=true', own: OFFER });
      await screen.findByTestId('issued-moment');
      expect(screen.queryByRole('heading', { name: 'Send by email' })).not.toBeInTheDocument();
    });
  });

  it('without the document_send feature there is no Send and no Not sent row', async () => {
    const { user } = portal(['document_actions'], sendable());
    await screen.findByTestId('issued-main-action');
    expect(screen.queryByTestId('issued-delivery')).toBeNull();
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(within(screen.getByRole('menu')).queryByRole('menuitem', { name: /^Send/ })).toBeNull();
  });

  it('a sent document offers Send again in Actions; its delivery reads Delivered, or Bounced', async () => {
    const delivered = portal(['document_actions', 'document_send'], sendable({ delivery: { state: 'SENT', at: '2026-12-09T12:32:00Z', channel: 'EMAIL', to: 'rami@example.com', emailState: 'DELIVERED' } }));
    expect(await screen.findByTestId('issued-delivery')).toHaveTextContent('Delivered');
    await delivered.user.click(screen.getByRole('button', { name: 'Actions' }));
    expect(within(screen.getByRole('menu')).getByRole('menuitem', { name: 'Send again' })).toBeInTheDocument();
  });

  it('a bounced send reads Bounced', async () => {
    portal(['document_actions', 'document_send'], sendable({ delivery: { ...NOT_SENT, emailState: 'BOUNCED' } }));
    expect(await screen.findByTestId('issued-delivery')).toHaveTextContent('Bounced');
  });
});


describe('A delivery note marked not for invoice (MUT-2568)', () => {
  const note = (o: Record<string, unknown> = {}) => document({ docType: 'DELIVERY_NOTE', customerId: C1, currency: 'ILS', gross: '0.00', settlement: null, outstanding: null, dueDate: null, overdue: false, deliveryNote: { pricesShown: false, status: 'ISSUED', cancellation: null, notForInvoice: true }, ...o });
  const ON = ['document_actions', 'portal_nav'];

  it('says so and is brought back, with Undo', async () => {
    const calls: unknown[] = [];
    const answer: Handler = (r) => {
      calls.push(r.body);
      const value = (r.body as { value: boolean }).value;
      return ok(note({ deliveryNote: { pricesShown: false, status: 'ISSUED', cancellation: null, notForInvoice: value } }));
    };
    let marked = true;
    const { user } = portal(ON, note(), {
      [`GET /v1/issued-documents/${DOC}`]: () => ok(note({ deliveryNote: { pricesShown: false, status: 'ISSUED', cancellation: null, notForInvoice: marked } })),
      [`PUT /v1/issued-documents/${DOC}/not-for-invoice`]: (r) => {
        marked = (r.body as { value: boolean }).value;
        return answer(r);
      },
    });
    const line = await screen.findByTestId('delivery-note-mark');
    expect(line).toHaveTextContent('Not for invoice');
    expect(within(line).getByTestId('delivery-note-make-invoice')).toBeInTheDocument();
    await user.click(within(line).getByTestId('delivery-note-back-to-invoice'));
    await waitFor(() => expect(screen.queryByTestId('delivery-note-mark')).toBeNull());
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await screen.findByTestId('delivery-note-mark');
    expect(calls).toEqual([{ value: false }, { value: true }]);
  });

  it('shows nothing with the switch off, or on a note not marked', async () => {
    portal(['document_actions'], note());
    await screen.findByTestId('issued-doc-title');
    expect(screen.queryByTestId('delivery-note-mark')).toBeNull();
  });
});
