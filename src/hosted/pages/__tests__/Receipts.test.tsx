import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { act, fireEvent, screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, ok, profile, renderPortal, stubApi, type Handler } from '../../__tests__/harness';
import type { ExpenseReceipt, ReceiptListItem } from '../../api/client';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';

/** MUT-260: Expenses › Receipts — the gallery, its counts, upload, the review page and approve. */

const R1 = 'b0000000-0000-4000-8000-000000000001';
const R2 = 'b0000000-0000-4000-8000-000000000002';
const R3 = 'b0000000-0000-4000-8000-000000000003';
const E1 = 'e0000000-0000-4000-8000-000000000001';
const GROCERIES = 'c0000000-0000-4000-8000-00000000000a';
const BASE = `/p/${ORG_A}/expenses/receipts`;
/** MUT-1418: the gallery is Expenses' To review view; its old address lands here. */
const GALLERY = `/p/${ORG_A}/expenses?view=receipts&layout=grid`;
const STORAGE = 'https://storage.googleapis.com/qa-bucket';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => {
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

function receipt(id: string, over: Partial<ReceiptListItem> = {}): ReceiptListItem {
  return {
    id,
    expenseId: null,
    filename: `${id.slice(-1)}.jpg`,
    mimeType: 'image/jpeg',
    sizeBytes: 1000,
    status: 'READY',
    filingStatus: 'TO_REVIEW',
    receivedOn: '2026-10-24',
    suggested: null,
    approved: null,
    approvedAt: null,
    version: 1,
    uploadedByUserId: null,
    createdAt: '2026-10-24T09:00:00Z',
    completedAt: '2026-10-24T09:00:01Z',
    uploadBatchId: null,
    reading: null,
    expense: null,
    invoiceOn: null,
    hasThumbnail: false,
    ...over,
  };
}

const plain = (item: ReceiptListItem): ExpenseReceipt => {
  const copy: Partial<ReceiptListItem> = { ...item };
  delete copy.expense;
  return copy as ExpenseReceipt;
};

const categories = { items: [{ id: GROCERIES, name: 'Groceries', color: null, archived: false, version: 1, createdAt: '', updatedAt: '' }] };

/** `firm`: a business profile with a team (MUT-960: the VAT and allocation fields follow `business`). */
function portal(path: string, world: { receipts?: ReceiptListItem[]; counts?: Handler; routes?: Record<string, Handler>; writable?: boolean; firm?: boolean } = {}) {
  const items = world.receipts ?? [];
  const routes: Record<string, Handler> = {
    'GET /v1/me': () => ok(me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' }, firm: world.firm ?? false, business: world.firm ?? false })])),
    ...emptyProfileRoutes(),
    'GET /v1/expense-categories': () => ok(categories),
    'GET /v1/vendors': () => ok({ items: [] }),
    'GET /v1/receipts/counts': world.counts ?? (() => ok({ toReview: items.filter((r) => r.filingStatus === 'TO_REVIEW').length, filed: items.filter((r) => r.filingStatus === 'FILED').length })),
    'GET /v1/receipts': ({ url }) => {
      const status = url.searchParams.get('filingStatus');
      return ok({ items: status ? items.filter((r) => r.filingStatus === status) : items, nextCursor: null });
    },
    ...Object.fromEntries(items.map((r) => [`GET /v1/receipts/${r.id}`, () => ok(plain(r))])),
    ...Object.fromEntries(items.map((r) => [`GET /v1/receipts/${r.id}/download`, ({ url }: { url: URL }) => url.searchParams.get('variant') === 'thumbnail' ? ok({ url: `${STORAGE}/${r.id}.thumb.webp`, expiresAt: '2099-01-01T00:00:00Z', filename: 'thumb.webp', mimeType: 'image/webp' }) : ok({ url: `${STORAGE}/${r.id}?d=${url.searchParams.get('disposition') ?? 'attachment'}`, expiresAt: '2099-01-01T00:00:00Z', filename: r.filename, mimeType: r.mimeType })])),
    ...world.routes,
  };
  const api = stubApi(routes);
  return { ...renderPortal(path), api };
}

describe('the Receipts tab (D1, D4)', () => {
  it('shows under Expenses with its To-review count when the library answers', async () => {
    portal(`/p/${ORG_A}/expenses/statements`, { receipts: [receipt(R1), receipt(R2)], routes: { 'GET /v1/expense-groups': () => ok({ items: [] }) } });
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    expect(await within(tabs).findByRole('link', { name: /^To review\s*2/ })).toBeInTheDocument();
  });

  it('is hidden when the library answers 404 (A11), and its page says it is not available', async () => {
    const { api } = portal(BASE, { counts: () => fail(404, 'NOT_FOUND') });
    const tabs = await screen.findByRole('navigation', { name: 'Expenses pages' });
    await waitFor(() => expect(api.count('GET /v1/receipts/counts')).toBe(1));
    expect(within(tabs).queryByRole('link', { name: /^To review/ })).toBeNull();
    // Not retried
    expect(api.count('GET /v1/receipts/counts')).toBe(1);
    expect(api.count('GET /v1/receipts')).toBe(0);
  });

  it('a 503 hides it too', async () => {
    const { api } = portal(BASE, { counts: () => fail(503, 'ATTACHMENTS_NOT_CONFIGURED') });
    await waitFor(() => expect(api.count('GET /v1/receipts/counts')).toBeGreaterThan(0));
    expect(await screen.findByRole('navigation', { name: 'Expenses pages' })).toBeInTheDocument();
    expect(screen.queryByRole('link', { name: /^To review/ })).toBeNull();
  });
});

describe('the gallery (AC1)', () => {
  it('lists To review by default, with counts on the filter, and sends filingStatus', async () => {
    const { api } = portal(BASE, { receipts: [receipt(R1), receipt(R2, { mimeType: 'application/pdf', filename: 'inv.pdf' }), receipt(R3, { filingStatus: 'FILED', expenseId: E1, expense: { vendor: 'Spinneys', title: null, amount: '212.00', currency: 'ILS', occurredOn: '2026-10-20', categoryId: null } })] });
    const grid = await screen.findByRole('list', { name: 'Documents' });
    await waitFor(() => expect(within(grid).getAllByRole('listitem')).toHaveLength(2));
    expect(api.calls.find((c) => c.url.pathname === '/v1/receipts')?.url.searchParams.get('filingStatus')).toBe('TO_REVIEW');
    expect(screen.getAllByRole('tab', { name: /To review\s*2/ }).at(-1)).toHaveAttribute('aria-selected', 'true');
    expect(screen.getByRole('tab', { name: /Filed\s*1/ })).toBeInTheDocument();
  });

  it('a PDF card shows a tile and fetches nothing; an image card loads its original (attachment)', async () => {
    const { api } = portal(BASE, { receipts: [receipt(R1), receipt(R2, { mimeType: 'application/pdf', filename: 'inv.pdf' })] });
    const pdfCard = await screen.findByRole('link', { name: 'Open inv.pdf' });
    expect(within(pdfCard).getByText('PDF')).toBeInTheDocument();
    await waitFor(() => expect(document.querySelector(`[data-receipt-id="${R1}"] img`)).toHaveAttribute('src', `${STORAGE}/${R1}?d=attachment`));
    expect(api.count(`GET /v1/receipts/${R2}/download`)).toBe(0);
  });

  it('MUT-1332: with a server thumbnail, a PDF card and an image card load the thumbnail, never the original', async () => {
    const { api } = portal(BASE, { receipts: [receipt(R1, { hasThumbnail: true }), receipt(R2, { mimeType: 'application/pdf', filename: 'inv.pdf', hasThumbnail: true })] });
    await waitFor(() => expect(document.querySelector(`[data-receipt-id="${R2}"] img`)).toHaveAttribute('src', `${STORAGE}/${R2}.thumb.webp`));
    await waitFor(() => expect(document.querySelector(`[data-receipt-id="${R1}"] img`)).toHaveAttribute('src', `${STORAGE}/${R1}.thumb.webp`));
    expect(document.querySelector(`[data-receipt-id="${R2}"] .hp-receipt-thumb-pdf`)).toBeNull();
    const asks = api.calls.filter((c) => c.url.pathname.endsWith('/download'));
    expect(asks.every((c) => c.url.searchParams.get('variant') === 'thumbnail')).toBe(true);
  });

  it('Filed shows the expense on each card; All sends no filter; the filter lives in the URL', async () => {
    const filed = receipt(R3, { filingStatus: 'FILED', expenseId: E1, expense: { vendor: 'Spinneys', title: null, amount: '212.00', currency: 'ILS', occurredOn: '2026-10-20', categoryId: null } });
    const { user, router, api } = portal(BASE, { receipts: [receipt(R1), filed] });
    await user.click(await screen.findByRole('tab', { name: /Filed/ }));
    expect(await screen.findByText('Spinneys')).toBeInTheDocument();
    expect(locationOf(router)).toContain('status=filed');
    await user.click(screen.getByRole('tab', { name: 'All' }));
    await waitFor(() => expect(api.calls.filter((c) => c.url.pathname === '/v1/receipts').some((c) => !c.url.searchParams.has('filingStatus'))).toBe(true));
  });
});

describe('upload (AC2, D9)', () => {
  it('starts, PUTs and completes each file, then the list and counts refresh', async () => {
    let listed = [receipt(R1)];
    const { user, api } = portal(BASE, {
      receipts: listed,
      routes: {
        'GET /v1/receipts': () => ok({ items: listed, nextCursor: null }),
        'POST /v1/receipts/uploads': ({ body }) => ok({ receipt: plain(receipt(R2, { status: 'PENDING_UPLOAD', filename: (body as { filename: string }).filename })), upload: { url: `${STORAGE}/upload/${R2}`, method: 'PUT', headers: { 'Content-Type': 'image/png' }, expiresAt: '2099-01-01T00:00:00Z' } }, 201),
        'PUT /qa-bucket/upload/b0000000-0000-4000-8000-000000000002': () => new Response(null, { status: 200 }),
        [`POST /v1/receipts/${R2}/complete`]: () => {
          listed = [receipt(R2, { filename: 'new.png', mimeType: 'image/png' }), ...listed];
          return ok(plain(listed[0]));
        },
      },
    });
    await screen.findByRole('list', { name: 'Documents' });
    const file = new File(['png'], 'new.png', { type: 'image/png' });
    await user.upload(screen.getByTestId('receipts-upload-input'), file);
    expect(await screen.findByRole('link', { name: 'Open new.png' })).toBeInTheDocument();
    const start = api.calls.find((c) => c.method === 'POST' && c.url.pathname === '/v1/receipts/uploads');
    expect(start?.body).toEqual({ filename: 'new.png', mimeType: 'image/png', sizeBytes: 3 });
    expect(start?.headers.get('Idempotency-Key')).toBeTruthy();
    expect(await screen.findByText('1 document added to To review')).toBeInTheDocument();
  });

  it('refuses a wrong type before any request', async () => {
    const { api } = portal(BASE, { receipts: [receipt(R1)] });
    await screen.findByRole('list', { name: 'Documents' });
    // The picker's accept would filter it; a drop or an "All files" pick still can't get past the rules.
    fireEvent.change(screen.getByTestId('receipts-upload-input'), { target: { files: [new File(['x'], 'notes.txt', { type: 'text/plain' })] } });
    expect(await screen.findByText('notes.txt: documents must be a PDF, JPEG or PNG file.')).toBeInTheDocument();
    expect(api.count('POST /v1/receipts/uploads')).toBe(0);
  });

  it('says why a 429 refused it: the pending cap, or the per-minute budget (A4)', async () => {
    const { user } = portal(BASE, {
      receipts: [receipt(R1)],
      routes: { 'POST /v1/receipts/uploads': () => fail(429, 'RATE_LIMITED', { reason: 'TOO_MANY_PENDING_UPLOADS' }) },
    });
    await screen.findByRole('list', { name: 'Documents' });
    await user.upload(screen.getByTestId('receipts-upload-input'), new File(['png'], 'a.png', { type: 'image/png' }));
    expect(await screen.findByText('Too many unfinished uploads. Finish or remove them, then try again.')).toBeInTheDocument();
  });

  it('a read-only profile has no Upload (D11)', async () => {
    portal(BASE, {
      receipts: [receipt(R1)],
      routes: { 'GET /v1/me': () => ok({ ...me([profile({ billing: { state: 'READ_ONLY', source: 'TRIAL', until: '2099-01-01T00:00:00Z' } as never })]), billingStanding: 'read-only' }) },
    });
    await screen.findByRole('list', { name: 'Documents' });
    expect(screen.queryByRole('button', { name: 'Upload document' })).toBeNull();
  });
});

const suggested = {
  readerVersion: 'phone-1',
  date: { value: '2026-10-24', source: 'qr' as const, confidence: 0.95 },
  totalMinor: { value: '8420', source: 'qr' as const, confidence: 0.95 },
  currency: { value: 'ILS', source: 'qr' as const, confidence: 0.95 },
  vendorName: { value: 'Shufersal', source: 'ocr' as const, confidence: 0.3 },
};

describe('the review page (AC3, D7, D8)', () => {
  it('calls the name Payee on a bank transfer confirmation (MUT-1576)', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: { ...suggested, transfer: true } })] });
    expect(await screen.findByLabelText('Payee')).toHaveValue('Shufersal');
    expect(screen.queryByLabelText('Supplier')).toBeNull();
  });

  it('prefills from the suggestion and marks each filled field', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested })] });
    const amount = await screen.findByLabelText(/Amount/);
    expect(amount).toHaveValue('84.20');
    expect(amount).toHaveAttribute('data-suggested', 'true');
    expect(screen.getByLabelText(/Currency/)).toHaveValue('ILS');
    expect(screen.getByLabelText(/^Date/)).toHaveValue('24/10/2026');
    expect(screen.getByLabelText('Supplier')).toHaveValue('Shufersal');
    expect(document.querySelector('[data-hint-for="amount"]')).toHaveTextContent('From the document');
    // Low confidence still fills; only the hint says so
    expect(document.querySelector('[data-hint-for="vendor"]')).toHaveTextContent('From the document — check it');
    expect(document.querySelector('[data-hint-for="category"]')).toBeNull();
  });

  it('an unsupported currency leaves the default currency and an empty amount, with what the receipt said (A13, A14)', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: { readerVersion: 'p', totalMinor: { value: '12345', source: 'qr', confidence: 1 }, currency: { value: 'BHD', source: 'qr', confidence: 1 } } })] });
    const amount = await screen.findByLabelText(/Amount/);
    expect(amount).toHaveValue('');
    expect(screen.getByLabelText(/Currency/)).toHaveValue('USD');
    expect(document.querySelector('[data-hint-for="amount"]')).toHaveTextContent('The document says BHD 12.345');
  });

  it('MUT-633: a currency the reader named but MTB3A does not take says so, and Approve waits for a hand-picked currency', async () => {
    let approvals = 0;
    const { user } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: { readerVersion: 'p', totalMinor: { value: '18', source: 'ocr', confidence: 0.9 }, unsupportedCurrency: { value: 'GBP', source: 'ocr', confidence: 0.9 } } })],
      routes: { [`POST /v1/receipts/${R1}/approve`]: () => { approvals += 1; return ok({}, 201); } },
    });
    const amount = await screen.findByLabelText(/Amount/);
    expect(document.querySelector('[data-hint-for="amount"]')).toHaveTextContent('The document says GBP 0.18. Pick its currency.');
    await user.type(amount, '0.18');
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: /^Approve/ }));
    expect(await screen.findByRole('alert')).toHaveTextContent('Pick the currency of this document');
    expect(approvals).toBe(0);
  });

  it('shows the original inline: an image, and Open full size on the inline URL', async () => {
    const { api } = portal(`${BASE}/${R1}`, { receipts: [receipt(R1)] });
    const img = await screen.findByRole('img', { name: 'Document 1.jpg' });
    expect(img).toHaveAttribute('src', `${STORAGE}/${R1}?d=attachment`);
    await waitFor(() => expect(screen.getByRole('link', { name: 'Open full size' })).toHaveAttribute('href', `${STORAGE}/${R1}?d=inline`));
    expect(screen.getByRole('link', { name: 'Open full size' })).toHaveAttribute('target', '_blank');
    expect(api.calls.some((c) => c.url.pathname === `/v1/receipts/${R1}/download` && c.url.searchParams.get('disposition') === 'inline')).toBe(true);
  });

  it('a PDF shows in an iframe', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { mimeType: 'application/pdf', filename: 'inv.pdf' })] });
    expect(await screen.findByTitle('Document inv.pdf (PDF)')).toHaveAttribute('src', `${STORAGE}/${R1}?d=inline`);
  });

  it('MUT-1330: Download asks for an attachment URL when pressed and saves the original under its name', async () => {
    const { downloadNavigator } = await import('../../data/download');
    const original = downloadNavigator.open;
    const open = vi.fn();
    downloadNavigator.open = open;
    try {
      const { user, api } = portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { mimeType: 'application/pdf', filename: 'inv.pdf' })] });
      await screen.findByTitle('Document inv.pdf (PDF)');
      const attachmentAsks = () => api.calls.filter((c) => c.url.pathname === `/v1/receipts/${R1}/download` && !c.url.searchParams.has('disposition')).length;
      expect(attachmentAsks()).toBe(0);
      await user.click(screen.getByRole('button', { name: 'Download' }));
      await waitFor(() => expect(open).toHaveBeenCalledWith(`${STORAGE}/${R1}?d=attachment`));
      expect(attachmentAsks()).toBe(1);
      expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
    } finally {
      downloadNavigator.open = original;
    }
  });

  it('MUT-1330: a Download that fails says so and can be pressed again', async () => {
    const { user } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { mimeType: 'application/pdf', filename: 'inv.pdf' })],
      routes: {
        [`GET /v1/receipts/${R1}/download`]: ({ url }) =>
          url.searchParams.get('disposition') === 'inline' ? ok({ url: `${STORAGE}/${R1}?d=inline`, expiresAt: '2099-01-01T00:00:00Z', filename: 'inv.pdf', mimeType: 'application/pdf' }) : fail(500, 'INTERNAL'),
      },
    });
    await screen.findByTitle('Document inv.pdf (PDF)');
    await user.click(screen.getByRole('button', { name: 'Download' }));
    expect(await screen.findByText("Couldn't prepare the download. Try again.")).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Download' })).toBeEnabled();
  });

  it('Approve files it without the suggestion (A1), keyed, then opens the next receipt', async () => {
    let approved: { body: unknown; key: string | null } | null = null;
    const { user, router } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested }), receipt(R2)],
      routes: {
        [`POST /v1/receipts/${R1}/approve`]: ({ body, headers }) => {
          approved = { body, key: headers.get('Idempotency-Key') };
          return ok({ expense: { id: E1, occurredOn: '2026-10-24', amount: '84.20', currency: 'ILS', title: null, vendor: 'Shufersal', categoryId: GROCERIES, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '' }, receipt: plain(receipt(R1, { filingStatus: 'FILED', expenseId: E1 })) }, 201);
        },
      },
    });
    await screen.findByLabelText(/Amount/);
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(locationOf(router)).toBe(`${BASE}/${R2}`));
    expect(approved!.body).toEqual({ occurredOn: '2026-10-24', amount: '84.20', currency: 'ILS', vendor: 'Shufersal', categoryId: GROCERIES });
    expect(approved!.body).not.toHaveProperty('suggested');
    expect(approved!.key).toBeTruthy();
    expect(await screen.findByText('Filed')).toBeInTheDocument();
  });

  async function approveWith(firstEmailApproval: boolean) {
    const { user, router } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested })],
      routes: { [`POST /v1/receipts/${R1}/approve`]: () => ok({ expense: { id: E1 }, receipt: plain(receipt(R1)), firstEmailApproval }, 201) },
    });
    await screen.findByLabelText(/Amount/);
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(locationOf(router)).toBe(GALLERY));
    return { user };
  }

  it('MUT-1142, MUT-1080: the first approved emailed receipt just says Filed (the server flags it once; the icon on the receipt carries the words)', async () => {
    await approveWith(true);
    const toast = await screen.findByTestId('toast-live');
    await waitFor(() => expect(toast).toHaveTextContent(/^Filed$/));
    expect(within(toast).queryByRole('button')).toBeNull();
  });

  it('MUT-1142: an ordinary approval says Filed, with no email icon', async () => {
    await approveWith(false);
    await waitFor(() => expect(screen.getByTestId('toast-live')).toHaveTextContent(/^Filed$/));
    expect(within(screen.getByTestId('toast-live')).queryByRole('button')).toBeNull();
  });

  it('the last receipt goes back to the gallery', async () => {
    const { user, router } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested })],
      routes: { [`POST /v1/receipts/${R1}/approve`]: () => ok({ expense: { id: E1 }, receipt: plain(receipt(R1)) }, 201) },
    });
    await screen.findByLabelText(/Amount/);
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(locationOf(router)).toBe(GALLERY));
  });

  it('409 RECEIPT_ALREADY_FILED offers the expense and refreshes into the Filed view (A10); a new key next time (A2)', async () => {
    let filed = false;
    const keys: (string | null)[] = [];
    const { user } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested })],
      routes: {
        [`GET /v1/receipts/${R1}`]: () => ok(plain(filed ? receipt(R1, { filingStatus: 'FILED', expenseId: E1 }) : receipt(R1, { suggested }))),
        [`POST /v1/receipts/${R1}/approve`]: ({ headers }) => {
          keys.push(headers.get('Idempotency-Key'));
          filed = true;
          return fail(409, 'CONFLICT', { reason: 'RECEIPT_ALREADY_FILED', expenseId: E1 });
        },
        [`GET /v1/expenses/${E1}`]: () => ok({ id: E1, occurredOn: '2026-10-20', amount: '99.00', currency: 'ILS', title: null, vendor: 'Bezeq', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '', receipts: [] }),
      },
    });
    await screen.findByLabelText(/Amount/);
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    expect(await screen.findByText('This document is already filed.')).toBeInTheDocument();
    expect(screen.getByRole('button', { name: 'Open expense' })).toBeInTheDocument();
    expect(await screen.findByRole('heading', { name: 'Filed document' })).toBeInTheDocument();
    expect(await screen.findByText('Bezeq')).toBeInTheDocument();
    expect(keys).toHaveLength(1);
  });

  it('422 ATTACHMENT_NOT_READY shows a banner', async () => {
    const { user } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested })],
      routes: { [`POST /v1/receipts/${R1}/approve`]: () => fail(422, 'VALIDATION_FAILED', { reason: 'ATTACHMENT_NOT_READY' }) },
    });
    await screen.findByLabelText(/Amount/);
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    expect(await screen.findByRole('alert')).toHaveTextContent("This document hasn't finished uploading");
  });

  it('a network failure keeps the key, so the retry replays (A2)', async () => {
    const keys: (string | null)[] = [];
    let first = true;
    const { user, router } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested })],
      routes: {
        [`POST /v1/receipts/${R1}/approve`]: ({ headers }) => {
          keys.push(headers.get('Idempotency-Key'));
          if (first) {
            first = false;
            throw new TypeError('Failed to fetch');
          }
          return ok({ expense: { id: E1 }, receipt: plain(receipt(R1)) }, 201);
        },
      },
    });
    await screen.findByLabelText(/Amount/);
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(keys).toHaveLength(1));
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(locationOf(router)).toBe(GALLERY));
    expect(keys[1]).toBe(keys[0]);
  });

  it('a filed receipt opened by link shows its expense from the expense itself (A3)', async () => {
    portal(`${BASE}/${R3}`, {
      receipts: [receipt(R3, { filingStatus: 'FILED', expenseId: E1 })],
      routes: { [`GET /v1/expenses/${E1}`]: () => ok({ id: E1, occurredOn: '2026-10-20', amount: '99.00', currency: 'ILS', title: null, vendor: 'Bezeq', categoryId: null, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '', receipts: [] }) },
    });
    expect(await screen.findByText('Bezeq')).toBeInTheDocument();
    expect(screen.getByRole('link', { name: 'Open expense' })).toHaveAttribute('href', `/p/${ORG_A}/expenses?expense=${E1}`);
    expect(screen.queryByRole('button', { name: 'Approve and file' })).toBeNull();
  });

  it('a receipt that is not there says so', async () => {
    portal(`${BASE}/${R2}`, { receipts: [receipt(R1)] });
    expect(await screen.findByText("This document isn't here")).toBeInTheDocument();
  });
});

describe('VAT read from the receipt (MUT-302)', () => {
  const withRate = { ...suggested, totalMinor: { value: '11700', source: 'qr' as const, confidence: 0.95 }, vatRateBasisPoints: { value: 1700, source: 'qr' as const, confidence: 0.9 }, vatMinor: { value: '1700', source: 'qr' as const, confidence: 0.9 } };
  const approveRoute = (seen: { body?: unknown }) => ({
    [`POST /v1/receipts/${R1}/approve`]: ({ body }: { body: unknown }) => {
      seen.body = body;
      return ok({ expense: { id: E1, occurredOn: '2026-10-24', amount: '117.00', currency: 'ILS', title: null, vendor: 'Shufersal', categoryId: GROCERIES, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '', vat: null }, receipt: plain(receipt(R1, { filingStatus: 'FILED', expenseId: E1 })) }, 201);
    },
  });

  it('OV1/AC3: on a personal profile a read rate shows no VAT row and approving sends no vat', async () => {
    const seen: { body?: unknown } = {};
    const { user } = portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: withRate })], routes: approveRoute(seen) });
    await screen.findByLabelText(/Amount/);
    expect(screen.queryByTestId('expense-vat')).toBeNull();
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).not.toHaveProperty('vat');
  });

  it('on a firm, the VAT row opens prefilled at the read rate, hinted, and approving sends it', async () => {
    const seen: { body?: unknown } = {};
    const { user } = portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: withRate })], routes: approveRoute(seen), firm: true });
    await screen.findByLabelText(/Amount/);
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 17%');
    expect(document.querySelector('[data-hint-for="vat"]')).toHaveTextContent('From the document');
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({ amount: '117.00', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1700 } });
  });

  it('D6: a VAT amount with no rate prefills nothing and says what the receipt showed', async () => {
    const noRate = { ...suggested, totalMinor: { value: '11700', source: 'ocr' as const, confidence: 0.9 }, vatMinor: { value: '1700', source: 'ocr' as const, confidence: 0.9 } };
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: noRate })], firm: true });
    await screen.findByLabelText(/Amount/);
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('No VAT recorded');
    expect(document.querySelector('[data-hint-for="vat"]')).toHaveTextContent('The document shows VAT of 17.00');
  });
});

describe('the allocation number (MUT-557)', () => {
  const big = { ...suggested, totalMinor: { value: '708000', source: 'ocr' as const, confidence: 0.9 }, vatRateBasisPoints: { value: 1800, source: 'ocr' as const, confidence: 0.9 }, vatMinor: { value: '108000', source: 'ocr' as const, confidence: 0.9 } };
  const ONE = `GET /v1/receipts/${R1}`;

  it('a read number fills the field on a firm, hinted, and approving sends it', async () => {
    const seen: { body?: unknown } = {};
    const read = { ...big, allocationNumber: { value: '304512876', source: 'ocr' as const, confidence: 0.9 } };
    const { user } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: read })],
      firm: true,
      routes: {
        [`POST /v1/receipts/${R1}/approve`]: ({ body }: { body: unknown }) => {
          seen.body = body;
          return ok({ expense: { id: E1, occurredOn: '2026-10-24', amount: '7080.00', currency: 'ILS', title: null, vendor: 'Shufersal', categoryId: GROCERIES, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '', vat: null, allocationNumber: '304512876', allocationNumberMissing: false }, receipt: plain(receipt(R1, { filingStatus: 'FILED', expenseId: E1 })) }, 201);
        },
      },
    });
    expect(await screen.findByDisplayValue('304512876')).toBeInTheDocument();
    expect(document.querySelector('[data-hint-for="allocationNumber"]')).toHaveTextContent('From the document');
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({ allocationNumber: '304512876' });
  });

  it('marks the field as needed when the server expects one and none was read', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: big })], firm: true, routes: { [ONE]: () => ok({ ...plain(receipt(R1, { suggested: big })), vendorDefaults: null, allocationNumberExpected: true }) } });
    const field = await screen.findByTestId('expense-allocation-number');
    await waitFor(() => expect(field).toHaveAttribute('data-needed', 'true'));
    expect(field).toHaveTextContent('This invoice needs an allocation number');
  });

  it('never on a personal profile', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: big })], routes: { [ONE]: () => ok({ ...plain(receipt(R1, { suggested: big })), vendorDefaults: null, allocationNumberExpected: true }) } });
    await screen.findByLabelText(/Amount/);
    expect(screen.queryByTestId('expense-allocation-number')).toBeNull();
  });
});

describe('the server reading the receipt (MUT-441 AC8, R10 #9)', () => {
  const READING = 'Reading the document…';
  const ONE = `GET /v1/receipts/${R1}`;
  const tick = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

  /** The receipt as the server returns it, switchable mid-test. */
  function reading(initial: ReceiptListItem, routes: Record<string, Handler> = {}, firm = false) {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = { current: initial };
    const rendered = portal(`${BASE}/${R1}`, { receipts: [initial], routes: { [ONE]: () => ok(plain(state.current)), ...routes }, firm });
    return { ...rendered, state };
  }

  it('shows Reading… and polls while pending; the suggestion fills the untouched fields, with hints only on those', async () => {
    const { api, user, state } = reading(receipt(R1, { reading: 'pending' }));
    expect(await screen.findByText(READING)).toBeInTheDocument();
    await user.type(screen.getByLabelText('Supplier'), 'Corner shop');
    await tick(3000);
    expect(api.count(ONE)).toBe(2);
    expect(screen.getByText(READING)).toBeInTheDocument();

    state.current = receipt(R1, { reading: 'done', suggested });
    await tick(3000);
    await waitFor(() => expect(screen.getByLabelText(/Amount/)).toHaveValue('84.20'));
    expect(screen.queryByText(READING)).toBeNull();
    expect(screen.getByLabelText(/Currency/)).toHaveValue('ILS');
    expect(screen.getByLabelText(/^Date/)).toHaveValue('24/10/2026');
    // Typed by the person: kept, and no hint
    expect(screen.getByLabelText('Supplier')).toHaveValue('Corner shop');
    expect(document.querySelector('[data-hint-for="vendor"]')).toBeNull();
    expect(document.querySelector('[data-hint-for="amount"]')).toHaveTextContent('From the document');
    expect(document.querySelector('[data-hint-for="date"]')).toHaveTextContent('From the document');
    // Done: no more polling
    const fetched = api.count(ONE);
    await tick(10_000);
    expect(api.count(ONE)).toBe(fetched);
  });

  // MUT-302: a rate read after the page opened fills the VAT row on a firm, only while untouched; never on a personal one (OV1).
  const readWithRate = { ...suggested, vatRateBasisPoints: { value: 1700, source: 'ocr' as const, confidence: 0.9 } };

  it('MUT-302: a late rate fills the untouched VAT row on a firm, hinted', async () => {
    const { state } = reading(receipt(R1, { reading: 'pending' }), {}, true);
    await screen.findByText(READING);
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('No VAT recorded');
    state.current = receipt(R1, { reading: 'done', suggested: readWithRate });
    await tick(3000);
    await waitFor(() => expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 17%'));
    expect(document.querySelector('[data-hint-for="vat"]')).toHaveTextContent('From the document');
  });

  it('MUT-302: a late rate leaves a VAT row the person already chose', async () => {
    const { user, state } = reading(receipt(R1, { reading: 'pending' }), {}, true);
    await screen.findByText(READING);
    await user.click(screen.getByRole('button', { name: /VAT/ }));
    await user.selectOptions(screen.getByLabelText('Treatment'), 'EXEMPT');
    state.current = receipt(R1, { reading: 'done', suggested: readWithRate });
    await tick(3000);
    await waitFor(() => expect(screen.getByLabelText(/Amount/)).toHaveValue('84.20'));
    expect(screen.getByLabelText('Treatment')).toHaveValue('EXEMPT');
    expect(document.querySelector('[data-hint-for="vat"]')).toBeNull();
  });

  it('MUT-302 (OV1): a late rate on a personal profile adds no VAT row and no VAT to the approve', async () => {
    let sent: unknown = null;
    const { user, state } = reading(receipt(R1, { reading: 'pending' }), {
      [`POST /v1/receipts/${R1}/approve`]: ({ body }) => {
        sent = body;
        return ok({ expense: { id: E1, occurredOn: '2026-10-24', amount: '84.20', currency: 'ILS', title: null, vendor: 'Shufersal', categoryId: GROCERIES, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '', vat: null }, receipt: plain(receipt(R1, { filingStatus: 'FILED', expenseId: E1 })) }, 201);
      },
    });
    await screen.findByText(READING);
    state.current = receipt(R1, { reading: 'done', suggested: readWithRate });
    await tick(3000);
    await waitFor(() => expect(screen.getByLabelText(/Amount/)).toHaveValue('84.20'));
    expect(screen.queryByTestId('expense-vat')).toBeNull();
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(sent).not.toBeNull());
    expect(sent).not.toHaveProperty('vat');
  });

  it('a field typed then cleared is not refilled', async () => {
    const { user, state } = reading(receipt(R1, { reading: 'pending' }));
    await screen.findByText(READING);
    const vendor = screen.getByLabelText('Supplier');
    await user.type(vendor, 'Shu');
    await user.clear(vendor);
    const amount = screen.getByLabelText(/Amount/);
    await user.type(amount, '1');
    await user.clear(amount);

    state.current = receipt(R1, { reading: 'done', suggested });
    await tick(3000);
    await waitFor(() => expect(screen.getByLabelText(/^Date/)).toHaveValue('24/10/2026'));
    expect(screen.getByLabelText('Supplier')).toHaveValue('');
    expect(screen.getByLabelText(/Amount/)).toHaveValue('');
    expect(document.querySelector('[data-hint-for="vendor"]')).toBeNull();
    expect(document.querySelector('[data-hint-for="amount"]')).toBeNull();
  });

  it('a suggestion that lands while Approve is in flight changes nothing; what was sent is what the person saw', async () => {
    let release: (response: Response) => void = () => undefined;
    let sent: unknown = null;
    const { user, state, router } = reading(receipt(R1, { reading: 'pending' }), {
      [`POST /v1/receipts/${R1}/approve`]: ({ body }) => {
        sent = body;
        return new Promise<Response>((resolve) => {
          release = resolve;
        });
      },
    });
    await screen.findByText(READING);
    await user.type(screen.getByLabelText(/Amount/), '10');
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(sent).not.toBeNull());

    state.current = receipt(R1, { reading: 'done', suggested });
    await tick(3000);
    await waitFor(() => expect(screen.queryByText(READING)).toBeNull());
    expect(screen.getByLabelText(/Amount/)).toHaveValue('10');
    expect(screen.getByLabelText('Supplier')).toHaveValue('');
    expect(screen.getByLabelText(/Currency/)).toHaveValue('USD');
    expect(document.querySelector('[data-hint-for="date"]')).toBeNull();
    expect(sent).toMatchObject({ amount: '10', currency: 'USD', categoryId: GROCERIES });
    expect(sent).not.toHaveProperty('vendor');
    expect(sent).not.toHaveProperty('suggested');

    release(ok({ expense: { id: E1 }, receipt: plain(receipt(R1, { filingStatus: 'FILED', expenseId: E1 })) }, 201));
    await waitFor(() => expect(locationOf(router)).toBe(GALLERY));
  });

  it('a suggestion that landed during an Approve that then failed fills the untouched fields once it ends (MUT-441 review)', async () => {
    let release: (response: Response) => void = () => undefined;
    const { user, state } = reading(receipt(R1, { reading: 'pending' }), {
      [`POST /v1/receipts/${R1}/approve`]: () =>
        new Promise<Response>((resolve) => {
          release = resolve;
        }),
    });
    await screen.findByText(READING);
    await user.type(screen.getByLabelText(/Amount/), '10');
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(screen.getByRole('button', { name: 'Filing…' })).toBeInTheDocument());

    state.current = receipt(R1, { reading: 'done', suggested });
    await tick(3000);
    await waitFor(() => expect(screen.queryByText(READING)).toBeNull());
    expect(screen.getByLabelText('Supplier')).toHaveValue('');

    release(fail(500, 'INTERNAL'));
    await waitFor(() => expect(screen.getByLabelText('Supplier')).toHaveValue('Shufersal'));
    expect(screen.getByLabelText(/^Date/)).toHaveValue('24/10/2026');
    // Typed by the person before Approve: kept.
    expect(screen.getByLabelText(/Amount/)).toHaveValue('10');
  });

  it('failed shows nothing special and does not poll; the form works as today', async () => {
    const { api, user } = reading(receipt(R1, { reading: 'failed' }));
    const amount = await screen.findByLabelText(/Amount/);
    expect(screen.queryByText(READING)).toBeNull();
    await user.type(amount, '12.50');
    expect(amount).toHaveValue('12.50');
    await tick(10_000);
    expect(api.count(ONE)).toBe(1);
  });

  it('stops polling two minutes after it first saw pending, and the Reading row goes', async () => {
    const { api } = reading(receipt(R1, { reading: 'pending' }));
    await screen.findByText(READING);
    await tick(60_000);
    expect(api.count(ONE)).toBeGreaterThan(10);
    await tick(63_000);
    const fetched = api.count(ONE);
    expect(fetched).toBeLessThanOrEqual(42);
    await tick(30_000);
    expect(api.count(ONE)).toBe(fetched);
    expect(screen.queryByText(READING)).toBeNull();
    expect(screen.getByLabelText(/Amount/)).toBeEnabled();
  });

  it.each([
    ['refetches that keep failing (500)', () => fail(500, 'INTERNAL')],
    ['a 404 (the receipt is gone)', () => fail(404, 'NOT_FOUND')],
  ])('stops polling on %s, and the Reading row goes (MUT-441 review)', async (_label, failure) => {
    const state = { failing: false };
    const { api } = reading(receipt(R1, { reading: 'pending' }), { [ONE]: () => (state.failing ? failure() : ok(plain(receipt(R1, { reading: 'pending' })))) });
    await screen.findByText(READING);
    state.failing = true;
    await tick(20_000);
    const fetched = api.count(ONE);
    await tick(60_000);
    expect(api.count(ONE)).toBe(fetched);
    expect(screen.queryByText(READING)).toBeNull();
  });

  it('null, as local mode and an unread receipt answer, never shows Reading… and never polls', async () => {
    const { api } = reading(receipt(R1, { reading: null }));
    await screen.findByLabelText(/Amount/);
    expect(screen.queryByText(READING)).toBeNull();
    await tick(10_000);
    expect(api.count(ONE)).toBe(1);
  });

  it('the gallery marks a receipt being read', async () => {
    portal(BASE, { receipts: [receipt(R1, { reading: 'pending' }), receipt(R2, { reading: 'failed' })] });
    await screen.findByRole('list', { name: 'Documents' });
    expect(await screen.findByText('Reading…')).toBeInTheDocument();
    expect(document.querySelector(`[data-receipt-id="${R1}"]`)).toHaveTextContent('Reading…');
    expect(document.querySelector(`[data-receipt-id="${R2}"]`)).not.toHaveTextContent('Reading…');
  });
});

describe('a known vendor’s currency and VAT on review (MUT-303)', () => {
  const bezeq = { vendorId: 'v9', currency: 'EUR' as const, vat: { treatment: 'STANDARD_RATED' as const, rateBasisPoints: 1600 } };
  const vendorOnly = { readerVersion: 'phone-1', vendorName: { value: 'Bezeq', source: 'ocr' as const, confidence: 0.8 } };
  const open = (suggestedFields: ReceiptListItem['suggested'], firm: boolean, seen: { body?: unknown } = {}) =>
    portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: suggestedFields })],
      firm,
      routes: {
        [`GET /v1/receipts/${R1}`]: () => ok({ ...plain(receipt(R1, { suggested: suggestedFields })), vendorDefaults: bezeq }),
        [`POST /v1/receipts/${R1}/approve`]: ({ body }: { body: unknown }) => {
          seen.body = body;
          return ok({ expense: { id: E1, occurredOn: '2026-10-24', amount: '116.00', currency: 'EUR', title: null, vendor: 'Bezeq', categoryId: GROCERIES, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '', vat: null }, receipt: plain(receipt(R1, { filingStatus: 'FILED', expenseId: E1 })) }, 201);
        },
      },
    });

  it('AC1: on a firm, a receipt that read only the vendor opens in its currency and VAT, says so, and approving sends them', async () => {
    const seen: { body?: unknown } = {};
    const { user } = open(vendorOnly, true, seen);
    await screen.findByLabelText(/Amount/);
    expect((screen.getByLabelText(/^Currency/) as HTMLSelectElement).value).toBe('EUR');
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 16%');
    await user.type(screen.getByLabelText(/Amount/), '116');
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).toMatchObject({ currency: 'EUR', vat: { treatment: 'STANDARD_RATED', rateBasisPoints: 1600 } });
  });

  it('MUT-775: a registration-no. match fills the vendor’s last category with its hint and the autofill underline; approving sends it', async () => {
    const seen: { body?: unknown } = {};
    portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: vendorOnly })],
      firm: false,
      routes: {
        [`GET /v1/receipts/${R1}`]: () => ok({ ...plain(receipt(R1, { suggested: vendorOnly })), vendorDefaults: { ...bezeq, vat: null, categoryId: GROCERIES } }),
        [`POST /v1/receipts/${R1}/approve`]: ({ body }: { body: unknown }) => {
          seen.body = body;
          return ok({ expense: { id: E1, occurredOn: '2026-10-24', amount: '116.00', currency: 'EUR', title: null, vendor: 'Bezeq', categoryId: GROCERIES, customerId: null, projectId: null, notes: null, createdByUserId: null, version: 1, createdAt: '', updatedAt: '', vat: null }, receipt: plain(receipt(R1, { filingStatus: 'FILED', expenseId: E1 })) }, 201);
        },
      },
    });
    await screen.findByLabelText(/Amount/);
    await waitFor(() => expect((screen.getByLabelText(/Category/) as HTMLSelectElement).value).toBe(GROCERIES));
    expect(screen.getByText('Last used for this supplier')).toBeInTheDocument();
    expect(document.querySelector('.hp-autofill-scope')).toHaveAttribute('data-autofill', 'category');
  });

  it('MUT-775: a category the person chose is never replaced, and the hint goes when they change it', async () => {
    const { user } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: vendorOnly })],
      firm: false,
      routes: { [`GET /v1/receipts/${R1}`]: () => ok({ ...plain(receipt(R1, { suggested: vendorOnly })), vendorDefaults: { ...bezeq, vat: null, categoryId: GROCERIES } }) },
    });
    await screen.findByLabelText(/Amount/);
    await waitFor(() => expect((screen.getByLabelText(/Category/) as HTMLSelectElement).value).toBe(GROCERIES));
    await user.selectOptions(screen.getByLabelText(/Category/), '');
    expect(screen.queryByText('Last used for this supplier')).toBeNull();
    expect(document.querySelector('.hp-autofill-scope')).not.toHaveAttribute('data-autofill');
  });

  it('R5/R6: what the receipt read stays: its currency and amount win over the vendor’s; the VAT still fills', async () => {
    open(suggested, true);
    await screen.findByLabelText(/Amount/);
    expect((screen.getByLabelText(/^Currency/) as HTMLSelectElement).value).toBe('ILS');
    expect((screen.getByLabelText(/Amount/) as HTMLInputElement).value).toBe('84.20');
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 16%');
  });

  it('R5: a VAT the vendor filled is replaced by a rate the server reads later', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = { current: receipt(R1, { reading: 'pending', suggested: vendorOnly }) };
    portal(`${BASE}/${R1}`, { receipts: [state.current], firm: true, routes: { [`GET /v1/receipts/${R1}`]: () => ok({ ...plain(state.current), vendorDefaults: bezeq }) } });
    await screen.findByLabelText(/Amount/);
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 16%');
    state.current = receipt(R1, { reading: 'done', suggested: { ...vendorOnly, vatRateBasisPoints: { value: 1700, source: 'ocr' as const, confidence: 0.9 } } });
    await vi.advanceTimersByTimeAsync(3000);
    await waitFor(() => expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 17%'));
    expect(document.querySelector('[data-hint-for="vat"]')).toHaveTextContent('From the document');
    vi.useRealTimers();
  });

  it('review #1: defaults that arrive once the server has read the receipt fill the untouched fields', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const state = { current: receipt(R1, { reading: 'pending' }), defaults: null as typeof bezeq | null };
    portal(`${BASE}/${R1}`, { receipts: [state.current], firm: true, routes: { [`GET /v1/receipts/${R1}`]: () => ok({ ...plain(state.current), vendorDefaults: state.defaults }) } });
    await screen.findByLabelText(/Amount/);
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('No VAT recorded');
    state.current = receipt(R1, { reading: 'done', suggested: vendorOnly });
    state.defaults = bezeq;
    await vi.advanceTimersByTimeAsync(3000);
    await waitFor(() => expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 16%'));
    expect((screen.getByLabelText(/^Currency/) as HTMLSelectElement).value).toBe('EUR');
    vi.useRealTimers();
  });

  it('review #8: a currency the receipt read that the portal doesn’t offer is never replaced by the vendor’s', async () => {
    open({ ...vendorOnly, currency: { value: 'GBP', source: 'ocr' as const, confidence: 0.9 } }, true);
    await screen.findByLabelText(/Amount/);
    expect((screen.getByLabelText(/^Currency/) as HTMLSelectElement).value).not.toBe('EUR');
    expect(screen.getByTestId('expense-vat-summary')).toHaveTextContent('VAT 16%');
  });

  it('R10: on a personal profile the currency fills and there is no VAT', async () => {
    const seen: { body?: unknown } = {};
    const { user } = open(vendorOnly, false, seen);
    await screen.findByLabelText(/Amount/);
    expect((screen.getByLabelText(/^Currency/) as HTMLSelectElement).value).toBe('EUR');
    expect(screen.queryByTestId('expense-vat')).toBeNull();
    await user.type(screen.getByLabelText(/Amount/), '10');
    await user.selectOptions(screen.getByLabelText(/Category/), GROCERIES);
    await user.click(screen.getByRole('button', { name: 'Approve and file' }));
    await waitFor(() => expect(seen.body).toBeDefined());
    expect(seen.body).not.toHaveProperty('vat');
  });
});

/** MUT-1011 (epic MUT-1006): AI reading in the review, on the offer, the fields it fills, its category and a replaced total. */
describe('AI reading in the review (MUT-1011)', () => {
  const OFFER = 'Fill the gaps with AI';
  const ai = <T,>(value: T, confidence = 0.9) => ({ value, source: 'ai' as const, confidence });
  const ocr = <T,>(value: T, confidence = 0.95) => ({ value, source: 'ocr' as const, confidence });
  /** MUT-1647: the review line is approach (b): shown while the ask due is `review`. */
  const aiState = (over: Record<string, unknown> = {}) => ({ on: false, available: true, offer: true, ask: 'review', missedCount: 0, cap: { used: 0, limit: 100, level: 'ok', resetsOn: '2027-01-01', window: 'month' }, ...over });
  /** MUT-1253: the `receipt_ai` agreement, said yes to unless a test says otherwise. */
  const AGREED = { id: 'receipt_ai', version: 2, answer: { version: 2, choice: 'yes', answeredAt: '2026-12-04T09:00:00.000Z' }, ask: false };
  const aiMe =
    (receiptAi: unknown, agreed = true) =>
    () =>
      ok({ ...me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' }, firm: false, business: false })]), consents: agreed ? [AGREED] : [{ ...AGREED, answer: null, ask: true }], ...(receiptAi ? { receiptAi } : {}) });
  /** OCR found a total and a date but no vendor. */
  const gap = { readerVersion: 'server-ocr-1', date: ocr('2026-10-24'), totalMinor: ocr('8420'), currency: ocr('ILS') };

  it('offers the read on a gap, and Read turns AI on for this receipt, collapses the offer and asks the receipt again', async () => {
    let body: unknown = null;
    let reads = 0;
    const { api } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: gap })],
      routes: {
        'GET /v1/me': aiMe(aiState()),
        [`GET /v1/receipts/${R1}`]: () => {
          reads += 1;
          return ok(plain(receipt(R1, { suggested: gap, reading: reads > 1 ? 'pending' : null })));
        },
        'PUT /v1/me/receipt-ai': ({ body: sent }) => {
          body = sent;
          return ok(aiState({ on: true, offer: false }));
        },
      },
    });
    const offer = await screen.findByRole('group', { name: OFFER });
    fireEvent.click(within(offer).getByRole('button', { name: 'Read' }));
    await waitFor(() => expect(body).toEqual({ on: true, at: 'prompt', approach: 'review', readFirst: R1 }));
    await waitFor(() => expect(screen.queryByRole('group', { name: OFFER })).toBeNull());
    expect(await screen.findByText('Reading the document…')).toBeInTheDocument();
    expect(api.count('PUT /v1/me/receipt-ai')).toBe(1);
  });

  it('MUT-1253: never agreed, Read opens the agreement; Agree and turn on records it from the prompt, then reads', async () => {
    const sent: unknown[] = [];
    const { api } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: gap })],
      routes: {
        'GET /v1/me': aiMe(aiState(), false),
        'PUT /v1/me/consents/receipt_ai': ({ body: answer }) => {
          sent.push(['agreement', answer]);
          return ok(AGREED);
        },
        'PUT /v1/me/receipt-ai': ({ body: on }) => {
          sent.push(['ai', on]);
          return ok(aiState({ on: true, offer: false }));
        },
      },
    });
    fireEvent.click(within(await screen.findByRole('group', { name: OFFER })).getByRole('button', { name: 'Read' }));
    const sheet = await screen.findByRole('complementary', { name: 'Read receipts with AI?' });
    expect(api.count('PUT /v1/me/receipt-ai')).toBe(0);
    fireEvent.click(within(sheet).getByRole('button', { name: 'Agree and turn on' }));
    await waitFor(() =>
      expect(sent).toEqual([
        ['agreement', { version: 2, choice: 'yes', source: 'prompt', surface: 'portal' }],
        ['ai', { on: true, at: 'prompt', approach: 'review', readFirst: R1 }],
      ]),
    );
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Read receipts with AI?' })).toBeNull());
  });

  it('MUT-1253: Not now on the agreement sends nothing and keeps the offer', async () => {
    const { api } = portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: gap })], routes: { 'GET /v1/me': aiMe(aiState(), false) } });
    fireEvent.click(within(await screen.findByRole('group', { name: OFFER })).getByRole('button', { name: 'Read' }));
    const sheet = await screen.findByRole('complementary', { name: 'Read receipts with AI?' });
    fireEvent.click(within(sheet).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('complementary', { name: 'Read receipts with AI?' })).toBeNull());
    expect(screen.getByRole('group', { name: OFFER })).toBeInTheDocument();
    expect(api.count('PUT /v1/me/consents/receipt_ai')).toBe(0);
    expect(api.count('PUT /v1/me/receipt-ai')).toBe(0);
    expect(api.count('POST /v1/me/receipt-ai/offer-dismissed')).toBe(0);
  });

  it('MUT-1647: Not now spends the review ask once and hides the line', async () => {
    let sent: unknown = null;
    const { api } = portal(`${BASE}/${R1}`, {
      receipts: [receipt(R1, { suggested: gap })],
      routes: {
        'GET /v1/me': aiMe(aiState()),
        'POST /v1/me/prompts/receiptAi/answer': ({ body }) => {
          sent = body;
          return ok({ timesShown: 2, hiddenUntil: null, lastAnswer: 'later', stoppedAt: null, due: true });
        },
      },
    });
    const offer = await screen.findByRole('group', { name: OFFER });
    fireEvent.click(within(offer).getByRole('button', { name: 'Not now' }));
    await waitFor(() => expect(screen.queryByRole('group', { name: OFFER })).toBeNull());
    expect(sent).toEqual({ answer: 'later', approach: 'review' });
    expect(api.count('POST /v1/me/receipt-ai/offer-dismissed')).toBe(0);
    expect(api.count('PUT /v1/me/receipt-ai')).toBe(0);
  });

  it.each([
    ['PT8: the ask due is not review (start, home, or none: answered, on, at the cap)', aiState({ offer: false, ask: 'home' }), gap],
    ['PT8: no ask due', aiState({ offer: false, ask: null }), gap],
    ['AI is not available', aiState({ available: false, offer: false, ask: null }), gap],
    ['no receiptAi in /v1/me', null, gap],
    ['OCR read everything with a confident total', aiState(), { ...gap, vendorName: ocr('Cafe') }],
  ])('no offer when %s', async (_label, receiptAi, suggestion) => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: suggestion })], routes: { 'GET /v1/me': aiMe(receiptAi) } });
    await screen.findByLabelText(/Amount/);
    expect(screen.queryByRole('group', { name: OFFER })).toBeNull();
  });

  it('PT14 (MUT-1647): the reads ran out (aiSkipped limit) for a Starter owner: one quiet line with the reset weekday and See plans, no review ask', async () => {
    const starterMe = () =>
      ok({ ...me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' }, firm: false, business: false, role: 'OWNER' })]), plan: { current: 'starter', businesses: null, soloTrialOffer: null }, consents: [AGREED], receiptAi: aiState({ on: true, ask: null, offer: false, cap: { used: 3, limit: 3, level: 'at_cap', resetsOn: '2026-12-20', window: 'week' } }) });
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: gap, aiSkipped: 'limit' })], routes: { 'GET /v1/me': starterMe } });
    const line = await screen.findByTestId('receipt-ai-limit');
    expect(line).toHaveTextContent(/This week's AI reads are used · Resets Sunday, December 20/);
    expect(within(line).getByRole('button', { name: 'See plans' })).toBeInTheDocument();
    expect(screen.queryByRole('group', { name: OFFER })).toBeNull();
  });

  it('PT15: the same line without See plans for someone who cannot upgrade', async () => {
    const memberMe = () => ok({ ...me([profile({ access: { payments: 'read', expenses: 'read-write', capture: 'read-write' }, firm: false, business: false, role: 'SUBMITTER' })]), consents: [AGREED], receiptAi: aiState({ on: true, ask: null, offer: false }) });
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: gap, aiSkipped: 'limit' })], routes: { 'GET /v1/me': memberMe } });
    const line = await screen.findByTestId('receipt-ai-limit');
    expect(line).toHaveTextContent(/This month's AI reads are used · Resets/);
    expect(within(line).queryByRole('button', { name: 'See plans' })).toBeNull();
  });

  it('no offer while the receipt is still being read', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { reading: 'pending' })], routes: { 'GET /v1/me': aiMe(aiState()) } });
    await screen.findByText('Reading the document…');
    expect(screen.queryByRole('group', { name: OFFER })).toBeNull();
  });

  it('a field the AI read is prefilled, editable, and says to check it; its category is prefilled with the autofill underline', async () => {
    const aiRead = { readerVersion: 'ai-haiku55-1', date: ai('2026-10-24'), totalMinor: ai('8420'), currency: ai('ILS'), vendorName: ai('Cafe Yafa'), categoryId: ai(GROCERIES, 0.8) };
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { suggested: aiRead })] });
    const amount = await screen.findByLabelText(/Amount/);
    expect(amount).toHaveValue('84.20');
    expect(screen.getByLabelText('Supplier')).toHaveValue('Cafe Yafa');
    expect(document.querySelector('[data-hint-for="amount"]')).toHaveTextContent('From the document — check it');
    expect(document.querySelector('[data-hint-for="vendor"]')).toHaveTextContent('From the document — check it');
    expect(screen.getByLabelText(/Category/)).toHaveValue(GROCERIES);
    expect(document.querySelector('[data-hint-for="category"]')).toHaveTextContent(/^From the document$/);
    expect(document.querySelector('[data-autofill="category"]')).not.toBeNull();
    fireEvent.change(screen.getByLabelText('Supplier'), { target: { value: 'My cafe' } });
    expect(screen.getByLabelText('Supplier')).toHaveValue('My cafe');
  });

  it('a late AI total replaces the unsure OCR one while untouched, and says to check it; a touched amount is kept', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const net = { readerVersion: 'server-ocr-1', date: ocr('2026-10-24'), vendorName: ocr('Cafe'), totalMinor: ocr('15670', 0.7), currency: ocr('ILS', 0.8) };
    const replaced = { ...net, readerVersion: 'ai-haiku55-1', totalMinor: ai('18490', 0.95) };
    const state = { current: receipt(R1, { reading: 'pending', suggested: net }) };
    portal(`${BASE}/${R1}`, { receipts: [state.current], routes: { 'GET /v1/me': aiMe(aiState({ on: true, offer: false })), [`GET /v1/receipts/${R1}`]: () => ok(plain(state.current)) } });
    expect(await screen.findByLabelText(/Amount/)).toHaveValue('156.70');
    state.current = receipt(R1, { reading: 'done', suggested: replaced });
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await waitFor(() => expect(screen.getByLabelText(/Amount/)).toHaveValue('184.90'));
    expect(document.querySelector('[data-hint-for="amount"]')).toHaveTextContent('From the document — check it');
  });

  it('a late AI total never replaces an amount the person typed', async () => {
    vi.useFakeTimers({ shouldAdvanceTime: true });
    const net = { readerVersion: 'server-ocr-1', date: ocr('2026-10-24'), vendorName: ocr('Cafe'), totalMinor: ocr('15670', 0.7), currency: ocr('ILS', 0.8) };
    const state = { current: receipt(R1, { reading: 'pending', suggested: net }) };
    portal(`${BASE}/${R1}`, { receipts: [state.current], routes: { 'GET /v1/me': aiMe(aiState({ on: true, offer: false })), [`GET /v1/receipts/${R1}`]: () => ok(plain(state.current)) } });
    const amount = await screen.findByLabelText(/Amount/);
    fireEvent.change(amount, { target: { value: '150.00' } });
    state.current = receipt(R1, { reading: 'done', suggested: { ...net, totalMinor: ai('18490', 0.95) } });
    await act(() => vi.advanceTimersByTimeAsync(3000));
    await waitFor(() => expect(screen.queryByText('Reading the document…')).toBeNull());
    expect(screen.getByLabelText(/Amount/)).toHaveValue('150.00');
  });
});


describe('a date the reader did not read (MUT-1792 AC5)', () => {
  const noDate = { readerVersion: 'server-ocr-1', totalMinor: { value: '12000', source: 'pdf-text' as const, confidence: 0.9 }, currency: { value: 'ILS', source: 'pdf-text' as const, confidence: 0.9 }, vendorName: { value: 'Cellopark', source: 'pdf-text' as const, confidence: 0.9 } };
  const unread = () => document.querySelector('[data-hint-for="date"][data-unread="true"]');

  it('says the date is unread, and does not mark the date as filled from the receipt', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { reading: 'done', suggested: noDate })] });
    await screen.findByLabelText(/Amount/);
    expect(unread()).toHaveTextContent('Date not read');
    expect(screen.getByLabelText(/^Date/)).not.toHaveAttribute('data-suggested');
  });

  it('a date that was read says nothing of the kind', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { reading: 'done', suggested })] });
    await screen.findByLabelText(/Amount/);
    expect(unread()).toBeNull();
    expect(document.querySelector('[data-hint-for="date"]')).toHaveTextContent('From the document');
  });

  it('nothing while the server is still reading, nor for a receipt that was never read (local mode)', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { reading: 'pending', suggested: noDate })] });
    await screen.findByLabelText(/Amount/);
    expect(unread()).toBeNull();
  });

  it('goes once the person sets the date', async () => {
    portal(`${BASE}/${R1}`, { receipts: [receipt(R1, { reading: 'done', suggested: noDate })] });
    const date = await screen.findByLabelText(/^Date/);
    expect(unread()).not.toBeNull();
    fireEvent.change(date, { target: { value: '2026-01-25' } });
    await waitFor(() => expect(unread()).toBeNull());
  });
});
