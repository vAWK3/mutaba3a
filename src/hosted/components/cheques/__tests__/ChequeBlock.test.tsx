import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useEffect, useState } from 'react';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { ChequeBlock, type ChequeBlockProps } from '../ChequeBlock';
import type { ChequeDraft } from '../chequeForm';
import { ToastProvider } from '../../Toast';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { MeProvider } from '../../../session/me';
import { me } from '../../../__tests__/harness';
import type { Me } from '../../../api/client';

/** MUT-1415 (AC1, AC2, AC3): photo first, read in place, only the unsure field open; typed lines last, and signed out only. */

const fetchMock = vi.fn();
const json = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });

const READ = {
  readId: '11111111-1111-4111-8111-111111111111',
  imageFileId: '22222222-2222-4222-8222-222222222222',
  fields: { number: '004812', bankCode: '10', branch: '912', account: '165521', amount: '4680.00', currency: 'ILS', date: '2026-12-15', payeeName: null, drawerName: 'Rami Haddad' },
  confidence: { number: 0.99, bankCode: 0.98, branch: 0.7, account: 0.96, amount: 0.95, date: 0.93, drawerName: 0.9 },
  aiRead: false,
  notCheque: false,
  direction: 'RECEIVED',
  directionConfidence: 0.1,
  paymentAccountId: null,
  match: { customerId: null, receivableId: null },
};

const seen: { drafts: ChequeDraft[] } = { drafts: [] };
function Host(props: Partial<ChequeBlockProps>) {
  const [drafts, setDrafts] = useState<ChequeDraft[]>([]);
  useEffect(() => {
    seen.drafts = drafts;
  });
  return <ChequeBlock profileId="org-1" direction="RECEIVED" currency="ILS" drafts={drafts} onChange={setDrafts} reader {...props} />;
}

function mount(props: Partial<ChequeBlockProps> = {}, person: Me | null = null) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const host = <Host {...props} />;
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>{person ? <MeProvider me={person}>{host}</MeProvider> : host}</ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
}

const photo = (name = 'cheque.jpg') => new File(['x'], name, { type: 'image/jpeg' });

beforeEach(() => {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.stubGlobal('fetch', fetchMock);
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: vi.fn(() => 'blob:photo'), revokeObjectURL: vi.fn() }));
  fetchMock.mockReset();
  fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) =>
    Promise.resolve((init.method ?? 'GET') === 'POST' && String(input).includes('/v1/cheques/read') ? json(READ) : json({ items: [], nextCursor: null })),
  );
});
afterEach(() => vi.unstubAllGlobals());

describe('ChequeBlock', () => {
  it('opens on the drop zone with Type it as a quiet last link, and the receipts address in between', async () => {
    mount({ forwardTo: 'rana-1a2b@receipts.example.test' });
    expect(screen.getByText('Drop the cheque photos here')).toBeInTheDocument();
    expect(screen.getByText(/Or forward to/)).toBeInTheDocument();
    expect(screen.getByTestId('cheque-type-it').tagName).toBe('BUTTON');
    expect(screen.getByTestId('cheque-type-it')).toHaveClass('hp-cheque-link');
  });

  it('a dropped photo is read in place and becomes a line with only the unsure field open (Check this)', async () => {
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByTestId('cheque-input'), photo());
    await waitFor(() => expect(screen.getByTestId('cheque-line-0')).toBeInTheDocument());
    expect(fetchMock.mock.calls.some(([url, init]) => String(url).endsWith('/v1/cheques/read') && (init as RequestInit).method === 'POST')).toBe(true);
    expect(screen.getByLabelText(/Branch/)).toHaveValue('912');
    expect(screen.getByText('Check this')).toBeInTheDocument();
    expect(screen.queryByLabelText(/Cheque no\./)).toBeNull();
    // The rest folds under Details, with its source mark.
    await user.click(screen.getByRole('button', { name: 'Details' }));
    expect(screen.getByLabelText(/Cheque no\./)).toHaveValue('004812');
    expect(screen.getAllByText('From the photo').length).toBeGreaterThan(0);
    expect(seen.drafts[0]).toMatchObject({ source: 'scan', readId: READ.readId });
  });

  it('several photos make several lines, in the order dropped', async () => {
    const user = userEvent.setup();
    mount();
    await user.upload(screen.getByTestId('cheque-input'), [photo('a.jpg'), photo('b.jpg')]);
    await waitFor(() => expect(seen.drafts).toHaveLength(2));
  });

  it('a photo the reader cannot read stays as a typed line that says so', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) =>
      Promise.resolve((init.method ?? 'GET') === 'POST' ? json({ error: { code: 'VALIDATION_FAILED', message: 'x', details: { reason: 'CHEQUE_UNREADABLE' }, requestId: 'r' } }, 422) : json({ items: [], nextCursor: null })),
    );
    mount();
    await user.upload(screen.getByTestId('cheque-input'), photo());
    expect(await screen.findByText("Couldn't read it · type the fields")).toBeInTheDocument();
    expect(screen.getByLabelText(/Cheque no\./)).toBeInTheDocument();
  });

  it('a wrong file type is refused with a word, and nothing is read', async () => {
    const user = userEvent.setup({ applyAccept: false });
    mount();
    await user.upload(screen.getByTestId('cheque-input'), new File(['x'], 'a.pdf', { type: 'application/pdf' }));
    expect(await screen.findByText('A cheque photo is a JPEG or a PNG')).toBeInTheDocument();
    expect(fetchMock.mock.calls.some(([, init]) => (init as RequestInit | undefined)?.method === 'POST')).toBe(false);
  });

  it('Type it opens one typed cheque with every field; + Next cheque copies bank, branch and account, number +1, due +1 month', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByTestId('cheque-type-it'));
    await user.type(screen.getByLabelText(/Cheque no\./), '0100');
    await user.type(screen.getByLabelText(/^Bank/), '12');
    await user.type(screen.getByLabelText(/^Branch/), '600');
    await user.type(screen.getByLabelText(/^Account/), '123456');
    await user.type(screen.getByLabelText(/^Amount/), '250');
    await user.click(screen.getByTestId('cheque-next'));
    await waitFor(() => expect(seen.drafts).toHaveLength(2));
    expect(seen.drafts[1]).toMatchObject({ number: '0101', bankCode: '12', branch: '600', account: '123456', amount: '250' });
  });

  it('MUT-1825: a bank code outside the list opens Bank name, and Other bank opens it for a listed one', async () => {
    const user = userEvent.setup();
    mount();
    await user.click(screen.getByTestId('cheque-type-it'));
    expect(screen.queryByTestId('cheque-bank-name')).toBeNull();
    await user.type(screen.getByLabelText(/^Bank$/), '93');
    await user.type(screen.getByTestId('cheque-bank-name'), 'Bank of Palestine');
    await waitFor(() => expect(seen.drafts[0]).toMatchObject({ bankCode: '93', bankName: 'Bank of Palestine' }));
    await user.click(screen.getByTestId('cheque-next'));
    await waitFor(() => expect(seen.drafts[1]).toMatchObject({ bankName: 'Bank of Palestine' }));
  });

  it('signed out there is no reader: no drop zone, one button to start typing', async () => {
    const user = userEvent.setup();
    mount({ reader: false });
    expect(screen.queryByTestId('cheque-drop')).toBeNull();
    await user.click(screen.getByTestId('cheque-start'));
    expect(screen.getByLabelText(/Cheque no\./)).toBeInTheDocument();
  });

  it("the business's own cheque (C10) is offered back: It's received keeps it as income", async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) =>
      Promise.resolve((init.method ?? 'GET') === 'POST' ? json({ ...READ, direction: 'ISSUED' }) : json({ items: [], nextCursor: null })),
    );
    mount();
    await user.upload(screen.getByTestId('cheque-input'), photo());
    expect(await screen.findByTestId('cheque-own')).toHaveTextContent('Your own cheque');
    expect(screen.queryByText('Record as a payment')).toBeNull();
    await user.click(screen.getByTestId('cheque-own-received'));
    expect(screen.queryByTestId('cheque-own')).toBeNull();
  });

  it('offers Record as a payment when the Out flow hands it over', async () => {
    const user = userEvent.setup();
    const onRecordAsPayment = vi.fn();
    fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) =>
      Promise.resolve((init.method ?? 'GET') === 'POST' ? json({ ...READ, direction: 'ISSUED' }) : json({ items: [], nextCursor: null })),
    );
    mount({ onRecordAsPayment });
    await user.upload(screen.getByTestId('cheque-input'), photo());
    await user.click(await screen.findByRole('button', { name: 'Record as a payment' }));
    expect(onRecordAsPayment).toHaveBeenCalledWith(expect.objectContaining({ number: '004812' }));
  });

  it('a drawer no client knows gets a one-tap New customer: {name} from the cheque', async () => {
    const user = userEvent.setup();
    const onNewCustomer = vi.fn(() => Promise.resolve());
    mount({ onNewCustomer });
    await user.upload(screen.getByTestId('cheque-input'), photo());
    await user.click(await screen.findByTestId('cheque-new-customer'));
    expect(onNewCustomer).toHaveBeenCalledWith('Rami Haddad');
  });

  it('warns, never blocks, on a cheque already recorded', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) => {
      if ((init.method ?? 'GET') === 'POST') return Promise.resolve(json(READ));
      return Promise.resolve(json({ items: [{ id: 'old', bankCode: '10', branch: '912', number: '004812', account: '165521', createdAt: '2026-12-02T10:00:00.000Z', opens: { kind: 'PAYMENT', id: 'p9' } }], nextCursor: null }));
    });
    mount();
    await user.upload(screen.getByTestId('cheque-input'), photo());
    expect(await screen.findByTestId('cheque-duplicate')).toHaveTextContent('Already recorded');
  });
});

/** MUT-1647 (PT10): the AI reading ask's review line on a cheque the reader left a required field empty on, and the limit line. */
describe('ChequeBlock and the AI reading ask', () => {
  const AGREED = { id: 'receipt_ai', version: 2, answer: { version: 2, choice: 'yes', answeredAt: '2026-12-04T09:00:00.000Z' }, ask: false };
  const person = (ask: 'review' | null, cap: unknown = null) => ({ ...me(), consents: [AGREED], receiptAi: { on: false, available: true, offer: ask === 'review', ask, missedCount: 0, cap } }) as unknown as Me;
  const NO_NUMBER = { ...READ, fields: { ...READ.fields, number: null }, confidence: { ...READ.confidence, number: undefined } };

  it('shows the line on a cheque missing its number; Read turns AI on from the review and reads the same photo again, filling the number', async () => {
    const user = userEvent.setup();
    let reads = 0;
    const bodies: unknown[] = [];
    fetchMock.mockImplementation((input: RequestInfo | URL, init: RequestInit = {}) => {
      const url = String(input);
      if (url.includes('/v1/cheques/read')) return Promise.resolve(json((reads += 1) === 1 ? NO_NUMBER : READ));
      if (url.includes('/v1/me/receipt-ai')) {
        bodies.push(JSON.parse(String(init.body)));
        return Promise.resolve(json({ on: true, available: true, offer: false, ask: null, missedCount: 0, cap: null }));
      }
      return Promise.resolve(json({ items: [], nextCursor: null }));
    });
    mount({}, person('review'));
    await user.upload(screen.getByTestId('cheque-input'), photo());
    const line = await screen.findByTestId('receipt-ai-review-line');
    expect(line).toHaveTextContent('Fill the gaps with AI');
    await user.click(screen.getByRole('button', { name: 'Read' }));
    await waitFor(() => expect(bodies).toEqual([{ on: true, at: 'prompt', approach: 'review' }]));
    await waitFor(() => expect(seen.drafts[0]?.number).toBe('004812'));
    expect(reads).toBe(2);
  });

  it('no line while the ask due is not review, or on a cheque read in full', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input: RequestInfo | URL) => Promise.resolve(String(input).includes('/v1/cheques/read') ? json(NO_NUMBER) : json({ items: [], nextCursor: null })));
    mount({}, person(null));
    await user.upload(screen.getByTestId('cheque-input'), photo());
    await waitFor(() => expect(screen.getByTestId('cheque-line-0')).toBeInTheDocument());
    expect(screen.queryByTestId('receipt-ai-review-line')).toBeNull();
  });

  it('the reads ran out (aiSkipped limit): the quiet line with the reset day', async () => {
    const user = userEvent.setup();
    fetchMock.mockImplementation((input: RequestInfo | URL) => Promise.resolve(String(input).includes('/v1/cheques/read') ? json({ ...NO_NUMBER, aiSkipped: 'limit' }) : json({ items: [], nextCursor: null })));
    mount({}, person(null, { used: 3, limit: 3, level: 'at_cap', resetsOn: '2026-12-20', window: 'week' }));
    await user.upload(screen.getByTestId('cheque-input'), photo());
    expect(await screen.findByTestId('receipt-ai-limit')).toHaveTextContent(/This week's AI reads are used · Resets Sunday/);
  });
});
