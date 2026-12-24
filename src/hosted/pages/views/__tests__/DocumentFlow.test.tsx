import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { mainActionOf, menuOf, type ActionContext } from '../issuedActions';
import { stepStart, stepText, type FlowStep } from '../issued/documentFlow';

vi.mock('../../../components/PdfPages', () => ({ PdfPages: ({ label }: { label: string }) => <div role="img" aria-label={label} data-testid="pdf-pages" /> }));
const { trackPortal } = vi.hoisted(() => ({ trackPortal: vi.fn(async () => {}) }));
vi.mock('../../../analytics/portalAnalytics', async (original) => ({ ...(await original<typeof import('../../../analytics/portalAnalytics')>()), trackPortal }));

/**
 * MUT-2142 (epic MUT-2132, layout A, DOCUMENT_FLOW): the document page renders what the server sends: the bar's main
 * button is `nextSteps.main`, `others` lead Actions, the rail says Next step, and Linked documents lists the chain.
 */
const PR = '9c000000-0000-4000-8000-000000000020';
const CN = '9c000000-0000-4000-8000-000000000022';
const RID = '9c000000-0000-4000-8000-000000000030';
const CLIENT = 'c1111111-1111-4111-8111-111111111111';
const OWN = profile({ id: ORG_A, name: 'Studio', writerOfRecord: null, owned: true, type: 'BUSINESS', isPersonalDefault: false, issuesInvoicesElsewhere: false, access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' } });
const meWith = (features: string[]) => ((m) => ({ ...m, user: { ...m.user, features: [...m.user.features, 'invoicing', 'document_actions', ...features] } }))(me([OWN]));
const SETUP = { steps: { details: 'done', logo: 'later', defaults: 'done', numbering: 'done', taxAuthority: 'later' }, canIssue: true, missing: [], introSeen: true, hasLogo: false, hasSignature: false, hasStamp: false, country: 'IL', countryLocked: false, liveJurisdictions: ['IL'] };
const ISSUER = { legalName: 'Studio', vatId: '516123452', country: 'IL', dealerType: 'LICENSED', address: null, city: null, phone: null, email: null, website: null, ink: 'BLACK', documentStyle: 'PROFESSIONAL', pricesIncludeVat: false, defaultLanguage: 'en', paymentTermsDays: 30, bankDetails: null, footerNote: null, version: 1 };
const step = (o: Partial<FlowStep> = {}): FlowStep => ({ action: 'RECORD_PAYMENT', docType: 'TAX_INVOICE_RECEIPT', appliesToDocumentId: PR, quoteId: null, fromEntry: null, amount: '500.00', currency: 'ILS', ...o });
const CREDIT = step({ action: 'ISSUE', docType: 'CREDIT_NOTE', appliesToDocumentId: PR, amount: '500.00' });
const chainItem = (id: string, docType: string, displayNumber: string, state: string, current = false, relation = 'ROOT') => ({ id, docType, number: 1, displayNumber, issuedAt: '2026-12-10T10:00:00Z', state, relation, current });

const base = (o: Record<string, unknown> = {}) => ({
  id: PR, docType: 'PAYMENT_REQUEST', number: 20, displayNumber: 'TI-0020', documentDate: '2026-12-10', issuedAt: '2026-12-10T10:00:00Z', currency: 'ILS',
  customer: { name: 'Al-Nour Development' }, customerId: CLIENT,
  lines: [{ index: 0, description: 'Logo', kind: 'SERVICE', quantity: '1', unitPrice: '500.00', discount: '0.00', net: '500.00', pricesIncludeVat: false, vatRateBasisPoints: 1800, vat: '90.00' }],
  gross: '590.00', subtotal: '500.00', vat: '90.00', net: '500.00', discount: '0.00', pricesIncludeVat: false,
  receivableId: RID, allocationNumber: null, paymentRequest: null, settled: null, settlement: 'OPEN', outstanding: '500.00', dueDate: null, overdue: false,
  delivery: { state: 'SHARED', at: '2026-12-10T14:40:00Z', channel: 'SHARE', to: null }, validUntil: null, fromQuote: null, quote: null,
  ...o,
});

function portal(doc: Record<string, unknown>, features: string[] = [], extra: Record<string, Handler> = {}) {
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(meWith(features)),
    ...emptyProfileRoutes(),
    'GET /v1/issuing/setup': () => ok(SETUP),
    'GET /v1/issuer': () => ok(ISSUER),
    'GET /v1/issuing/due-suggestion': () => ok({ days: 14, source: 'NONE' }),
    'GET /v1/customers': () => ok({ items: [{ id: CLIENT, name: 'Al-Nour Development', version: 1, country: 'IL', taxId: '516000000', kind: 'BUSINESS', vatTreatment: null }], nextCursor: null }),
    [`GET /v1/customers/${CLIENT}`]: () => ok({ id: CLIENT, name: 'Al-Nour Development', version: 1, country: 'IL', taxId: '516000000', kind: 'BUSINESS', vatTreatment: null }),
    [`GET /v1/issued-documents/${PR}`]: () => ok(doc),
    [`GET /v1/issued-documents/${CN}`]: () => ok({ ...base({ id: CN, docType: 'CREDIT_NOTE', displayNumber: 'CN-0001', settlement: null, outstanding: null, receivableId: null }) }),
    [`GET /v1/receivables/${RID}`]: () => ok({ id: RID, origin: 'ISSUED_DOCUMENT', originId: PR, outstanding: '500.00', credited: '0.00', gross: '590.00', status: 'OPEN', currency: 'ILS', customerId: CLIENT, version: 1 }),
    ...extra,
    'POST /v1/issued-documents/preview': () => ok({ lines: [{ net: '1.00', vat: '0.00', gross: '1.00' }], net: '1.00', vat: '0.00', gross: '1.00', vatRateBasisPoints: 1800, fx: null, vatTreatment: 'STANDARD', allocation: null, creditNote: null, warnings: [], validUntil: null, fromQuote: null }),
  };
  stubApi(routes);
  return renderPortal(`/p/${ORG_A}/documents/issued/${PR}`);
}

beforeEach(() => {
  trackPortal.mockClear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => localStorage.clear());

describe('the document page renders the server\'s steps (MUT-2142)', () => {
  it('the main button is the step, the rail says Next step with its line, and Actions lists the others with their lines', async () => {
    const { user } = portal(base({ nextSteps: { main: step(), others: [CREDIT] }, chain: [] }));
    expect(await screen.findByTestId('issued-main-action')).toHaveTextContent('Record payment');
    const next = await screen.findByTestId('next-step');
    expect(within(next).getByRole('heading', { name: 'Next step' })).toBeInTheDocument();
    expect(next).toHaveTextContent('Tax invoice/receipt · ₪500.00');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const credit = await screen.findByRole('menuitem', { name: 'Issue a credit note' });
    expect(credit).toBeInTheDocument();
    await waitFor(() => expect(trackPortal).toHaveBeenCalledWith('document_next_step_shown', { from_type: 'payment_request', to_type: 'tax_invoice_receipt', others_count: 1, business_type: 'licensed' }));
  });

  it('taking the credit step from Actions opens the credit note and counts it', async () => {
    const { user } = portal(base({ nextSteps: { main: step(), others: [CREDIT] }, chain: [] }));
    await user.click(await screen.findByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Issue a credit note' }));
    expect(await screen.findByRole('dialog', { name: 'Issue a document' })).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('document_next_step_taken', { from_type: 'payment_request', to_type: 'credit_note', action: 'issue', main: false, via: 'menu' });
  });

  it('a step the page has never heard of renders as the server sent it (no step logic on the device)', async () => {
    const made = step({ action: 'ISSUE', docType: 'RECEIPT', appliesToDocumentId: PR, amount: '120.00' });
    const { user } = portal(base({ nextSteps: { main: made, others: [] }, chain: [] }));
    const main = await screen.findByTestId('issued-main-action');
    expect(main).toHaveTextContent('Issue Receipt');
    expect(screen.getByTestId('next-step')).toHaveTextContent('₪120.00');
    await user.click(main);
    expect(await screen.findByRole('dialog', { name: 'Issue a document' })).toBeInTheDocument();
    expect(trackPortal).toHaveBeenCalledWith('document_next_step_taken', expect.objectContaining({ to_type: 'receipt', main: true, via: 'bar' }));
  });

  it('no main step: no Next step section, and the bar falls back to Download', async () => {
    portal(base({ nextSteps: { main: null, others: [] }, chain: [] }));
    expect(await screen.findByTestId('issued-main-action')).toHaveTextContent('Download');
    expect(screen.queryByTestId('next-step')).not.toBeInTheDocument();
  });

  it('Send keeps the main button while the document has not gone out; the step leads Actions', async () => {
    const { user } = portal(base({ delivery: { state: 'NOT_SENT', at: null, channel: null, to: null }, nextSteps: { main: step(), others: [] }, chain: [] }), ['document_send']);
    expect(await screen.findByTestId('issued-main-action')).toHaveTextContent('Send');
    await user.click(screen.getByRole('button', { name: 'Actions' }));
    const items = await screen.findAllByRole('menuitem');
    expect(items[0]).toHaveTextContent('Record payment');
  });

  it('without nextSteps the page is as it was (Record payment from the legacy rule, no Next step, no Linked documents)', async () => {
    portal(base());
    expect(await screen.findByTestId('issued-main-action')).toHaveTextContent('Record payment');
    expect(screen.queryByTestId('next-step')).not.toBeInTheDocument();
    expect(screen.queryByTestId('linked-documents')).not.toBeInTheDocument();
  });
});

describe('a tax invoice for an earlier document (MUT-2169, ADR-642)', () => {
  const t = (key: string) => key;
  const none = { t, from: 'next_step' as const, quoteStart: () => null, creditStart: () => ({}) };
  it('maps the receipt step: the receipt is the original, the client and the receipt\'s amount come with it', () => {
    const open = stepStart({ id: RID, customerId: CLIENT, currency: 'ILS', receivableId: null, docType: 'RECEIPT' }, step({ action: 'ISSUE', docType: 'TAX_INVOICE', appliesToDocumentId: RID, amount: '590.00' }), none);
    expect(open).toMatchObject({ docType: 'TAX_INVOICE', appliesToDocumentId: RID, customerId: CLIENT, pricesIncludeVat: true, appliesToType: 'receipt', lines: [expect.objectContaining({ unitPrice: '590.00', pricesIncludeVat: true })] });
  });
  it('maps the transaction invoice step with its open amount and a foreign currency', () => {
    const open = stepStart({ id: PR, customerId: CLIENT, currency: 'USD', receivableId: RID, docType: 'PAYMENT_REQUEST' }, step({ action: 'ISSUE', docType: 'TAX_INVOICE', appliesToDocumentId: PR, amount: '120.00', currency: 'USD' }), none);
    expect(open).toMatchObject({ docType: 'TAX_INVOICE', appliesToDocumentId: PR, currency: 'USD', appliesToType: 'transaction_invoice', lines: [expect.objectContaining({ unitPrice: '120.00' })] });
  });
  it('the drawer sends appliesToDocumentId with the tax invoice', async () => {
    let sent: Record<string, unknown> | null = null;
    const main = step({ action: 'ISSUE', docType: 'TAX_INVOICE', appliesToDocumentId: PR, amount: '590.00' });
    const { user } = portal(base({ nextSteps: { main, others: [] }, chain: [] }), [], {
      'POST /v1/issued-documents': (r) => {
        sent = r.body as Record<string, unknown>;
        return ok({ id: 'doc-9', ...sent, docType: 'TAX_INVOICE' }, 201);
      },
    });
    await user.click(await screen.findByTestId('issued-main-action'));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sent).toMatchObject({ docType: 'TAX_INVOICE', appliesToDocumentId: PR, customerId: CLIENT }));
  });
  it('MUT-2194: the credit note of a tax invoice with no Owed of its own starts at the server\'s amount, with the document\'s own lines', async () => {
    let sent: Record<string, unknown> | null = null;
    const { user } = portal(base({ docType: 'TAX_INVOICE', receivableId: null, settlement: 'PAID', outstanding: '0.00', nextSteps: { main: null, others: [step({ action: 'ISSUE', docType: 'CREDIT_NOTE', appliesToDocumentId: PR, amount: '590.00' })] }, chain: [] }), [], {
      'POST /v1/issued-documents': (r) => {
        sent = r.body as Record<string, unknown>;
        return ok({ id: 'doc-9', ...sent, docType: 'CREDIT_NOTE' }, 201);
      },
    });
    await user.click(await screen.findByRole('button', { name: 'Actions' }));
    await user.click(await screen.findByRole('menuitem', { name: 'Issue a credit note' }));
    const drawer = within(await screen.findByRole('dialog', { name: 'Issue a document' }));
    await waitFor(() => expect(drawer.getByTestId('issue-submit')).toBeEnabled());
    await user.click(drawer.getByTestId('issue-submit'));
    await waitFor(() => expect(sent).toMatchObject({ docType: 'CREDIT_NOTE', originalId: PR, lines: [expect.objectContaining({ description: 'Logo', unitPrice: '500.00' })] }));
  });
  it('Linked documents shows a tax invoice that documents a receipt or closes a transaction invoice', async () => {
    portal(base({ nextSteps: { main: null, others: [] }, chain: [chainItem(PR, 'PAYMENT_REQUEST', 'TI-0020', 'OPEN', true), chainItem('t2', 'TAX_INVOICE', 'TX-0003', 'ISSUED', false, 'INVOICES_REQUEST'), chainItem('t3', 'TAX_INVOICE', 'TX-0004', 'ISSUED', false, 'DOCUMENTS_RECEIPT')] }));
    const rows = within(await screen.findByTestId('linked-documents')).getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('TI-0020'), expect.stringMatching(/Tax invoice.*TX-0003/), expect.stringMatching(/Tax invoice.*TX-0004/)]);
  });
});

describe('Linked documents (MUT-2142)', () => {
  const chain = [chainItem('q1', 'QUOTE', 'QT-0001', 'ISSUED'), chainItem(PR, 'PAYMENT_REQUEST', 'TI-0020', 'OPEN', true, 'ISSUED_FROM_QUOTE'), chainItem('t1', 'TAX_INVOICE_RECEIPT', 'RC-0007', 'CANCELLED', false, 'SETTLES_REQUEST'), chainItem(CN, 'CREDIT_NOTE', 'CN-0001', 'ISSUED', false, 'CREDITS')];

  it('lists the chain in the server\'s order, marks the current one inert, and says only what is wrong', async () => {
    portal(base({ nextSteps: { main: null, others: [] }, chain }));
    const list = within(await screen.findByTestId('linked-documents'));
    expect(list.getByRole('heading', { name: 'Linked documents' })).toBeInTheDocument();
    const rows = list.getAllByRole('button');
    expect(rows.map((r) => r.textContent)).toEqual([expect.stringContaining('QT-0001'), expect.stringContaining('TI-0020'), expect.stringContaining('RC-0007'), expect.stringContaining('CN-0001')]);
    expect(rows[1]).toHaveAttribute('aria-current', 'true');
    expect(rows[1]).toHaveAttribute('aria-disabled', 'true');
    expect(rows[2]).toHaveTextContent('Cancelled');
    expect(rows[0]).not.toHaveTextContent('Issued');
    expect(rows[3]).not.toHaveTextContent('Issued');
  });

  it('opens a linked document and counts its position', async () => {
    const { user } = portal(base({ nextSteps: { main: null, others: [] }, chain }));
    const list = within(await screen.findByTestId('linked-documents'));
    await user.click(list.getByRole('button', { name: /CN-0001/ }));
    expect(trackPortal).toHaveBeenCalledWith('document_chain_opened', { from_type: 'payment_request', to_type: 'credit_note', position: 4 });
    await waitFor(() => expect(screen.getByTestId('issued-doc-title')).toHaveTextContent('CN-0001'));
  });

  it('is hidden when the chain is one document', async () => {
    portal(base({ nextSteps: { main: null, others: [] }, chain: [chainItem(PR, 'PAYMENT_REQUEST', 'TI-0020', 'OPEN', true)] }));
    await screen.findByTestId('issued-main-action');
    expect(screen.queryByTestId('linked-documents')).not.toBeInTheDocument();
  });
});

describe('step names and mapping (pure)', () => {
  const t = (key: string, vars: Record<string, string> = {}) => `${key}${Object.keys(vars).length ? JSON.stringify(vars) : ''}`;
  it('names each kind of step, and a credit note has no line', () => {
    expect(stepText(step({ action: 'ISSUE_FROM_QUOTE', docType: 'PAYMENT_REQUEST' }), t, '₪1').label).toBe('hosted.issueFirst.issueFromQuote');
    expect(stepText(step({ action: 'ISSUE', docType: 'RECEIPT', fromEntry: { received: 'e1', shareOf: null } }), t, '₪1').label).toBe('hosted.issueFirst.issueForRecordedPayment');
    expect(stepText(CREDIT, t, '₪1').meta).toBeNull();
    expect(stepText(step({ action: 'ISSUE', docType: 'TAX_INVOICE' }), t, '₪1').meta).toBe('₪1');
  });
  it('maps a payment recorded elsewhere to the issue start with its entry and share', () => {
    const open = stepStart({ id: PR, customerId: CLIENT, currency: 'ILS', receivableId: RID, docType: 'PAYMENT_REQUEST' }, step({ action: 'ISSUE', docType: 'RECEIPT', fromEntry: { received: 'e1', shareOf: 'e0' } }), { t, from: 'next_step', quoteStart: () => null, creditStart: () => ({}) });
    expect(open).toMatchObject({ docType: 'RECEIPT', typeSource: 'next_step', from: 'next_step', appliesToDocumentId: PR, fromEntry: { kind: 'received', id: 'e1', shareOf: 'e0' } });
  });
});

describe('the actions table with the server\'s steps (pure)', () => {
  const ctx: ActionContext = { canIssue: true, canSend: false, online: true, canRecordPayment: true, canCredit: true, canConvert: true, flow: true };
  const doc = { docType: 'TAX_INVOICE', settlement: 'OPEN', outstanding: '500.00', delivery: { state: 'SENT' }, paymentRequest: null, quote: null } as never;
  it('with flow on, Record payment, Issue from quote and the credit note are the server\'s steps, not items of the table', () => {
    expect(mainActionOf(doc, ctx)).toBe('download');
    expect(menuOf(doc, ctx)).not.toContain('record_payment');
    expect(menuOf(doc, ctx)).not.toContain('credit_note');
    expect(mainActionOf(doc, { ...ctx, flow: false })).toBe('record_payment');
  });
});
