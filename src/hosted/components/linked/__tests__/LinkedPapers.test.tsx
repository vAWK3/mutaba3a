import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { render, screen, waitFor, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { ToastProvider } from '../../Toast';
import { LinkedPapers, type LinkedPapersProps } from '../LinkedPapers';
import type { LinkedRowModel } from '../../../data/linkedPapers';

/** MUT-2178 (epic MUT-2175): Linked documents with outside papers: visibility, the paper row, Link a document, Unlink and Undo. */

beforeEach(() => localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en'));

const calls: Array<{ method: string; path: string; body: unknown }> = [];
const ok = (body: unknown, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const file = { id: 'r1', expenseId: null, billId: null, filename: 'dn-5534.pdf', mimeType: 'application/pdf', sizeBytes: 100, status: 'READY', filingStatus: 'TO_REVIEW', documentKind: 'DELIVERY_NOTE', version: 3, suggested: null, receivedOn: '2026-12-10', reading: 'done' };

beforeEach(() => {
  calls.length = 0;
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init: RequestInit = {}) => {
      const method = (init.method ?? 'GET').toUpperCase();
      const path = new URL(String(input), 'http://portal.test').pathname;
      calls.push({ method, path, body: init.body ? JSON.parse(String(init.body)) : null });
      if (method === 'GET' && path === '/v1/receipts') return ok({ items: [file], nextCursor: null });
      if (method === 'GET' && path === '/v1/bills/b1/link-matches') return ok({ items: [] });
      if (method === 'GET' && path === '/v1/receipts/r1') return ok(file);
      if (method === 'POST' && path === '/v1/bills/b1/papers') return ok({ receipt: file, linked: [] });
      if (method === 'DELETE' && path === '/v1/bills/b1/papers/r1') return ok({ receipt: file, linked: [] });
      return ok({ error: { code: 'NOT_FOUND', message: 'nf' } }, 404);
    }),
  );
});
afterEach(() => vi.unstubAllGlobals());

const paper: LinkedRowModel = { key: 'PAPER:r1', row: 'paper', kind: 'DELIVERY_NOTE', number: '5534', date: '2026-12-10', fileType: 'PDF', fileId: 'r1' };
const context = { creditsOn: true, billOpen: true, waiting: [], expenseNeedsReceipt: false };

function renderIt(extra: Partial<LinkedPapersProps> = {}) {
  const queryClient = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
  const onReread = vi.fn();
  render(
    <QueryClientProvider client={queryClient}>
      <HostedLanguageProvider>
        <ToastProvider>
          <LinkedPapers profileId="org-1" target={{ type: 'bill', id: 'b1' }} rows={[]} context={context} canWrite onReread={onReread} {...extra} />
        </ToastProvider>
      </HostedLanguageProvider>
    </QueryClientProvider>,
  );
  return { onReread };
}

describe('Linked documents with papers (MUT-2178)', () => {
  it('every row has a leading icon from the set, Other included (MUT-2200)', () => {
    const other: LinkedRowModel = { ...paper, key: 'PAPER:r2', kind: 'OTHER', number: null, fileId: 'r2' };
    const order: LinkedRowModel = { ...paper, key: 'PAPER:r3', kind: 'ORDER', number: '12', fileId: 'r3' };
    renderIt({ rows: [paper, other, order] });
    const rows = screen.getAllByRole('button').filter((b) => b.classList.contains('hp-you-row') && !b.textContent?.includes('Link a document'));
    expect(rows).toHaveLength(3);
    for (const row of rows) expect(row.querySelector('svg')).not.toBeNull();
  });

  it('write access, no rows: the Link row alone, no heading', () => {
    renderIt();
    expect(screen.getByRole('button', { name: 'Link a document' })).toBeInTheDocument();
    expect(screen.queryByRole('heading', { name: 'Linked documents' })).not.toBeInTheDocument();
  });

  it('read-only with no rows renders nothing', () => {
    renderIt({ canWrite: false });
    expect(screen.queryByTestId('linked-documents')).not.toBeInTheDocument();
  });

  it('read-only with a paper: heading and row, no Link row', () => {
    renderIt({ canWrite: false, rows: [paper] });
    expect(screen.getByRole('heading', { name: 'Linked documents' })).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: 'Link a document' })).not.toBeInTheDocument();
  });

  it('a paper row is kind and number, then date and file type, never an amount', () => {
    renderIt({ rows: [paper] });
    const row = screen.getByRole('button', { name: /Delivery note/ });
    expect(row).toHaveTextContent('Delivery note 5534');
    expect(row).toHaveTextContent('Dec 10, 2026');
    expect(row).toHaveTextContent('PDF');
    expect(row.textContent).not.toMatch(/₪|\d+\.\d\d/);
    expect(screen.getByRole('button', { name: 'Link a document' })).toBeInTheDocument();
  });

  it('Unlink has no confirm, offers Undo, and Undo links it again', async () => {
    const user = userEvent.setup();
    const { onReread } = renderIt({ rows: [paper] });
    await user.click(screen.getByRole('button', { name: /Delivery note/ }));
    await user.click(await screen.findByRole('button', { name: 'Unlink' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'DELETE' && c.path === '/v1/bills/b1/papers/r1')).toBe(true));
    await waitFor(() => expect(onReread).toHaveBeenCalled());
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/bills/b1/papers')).toBe(true));
  });

  it('Link a document: the three sources, a To review file arrives with its kind and the primary says Link', async () => {
    const user = userEvent.setup();
    renderIt();
    await user.click(screen.getByRole('button', { name: 'Link a document' }));
    const pane = await screen.findByTestId('link-pane');
    expect(within(pane).getByRole('button', { name: 'Upload a file' })).toBeInTheDocument();
    expect(within(pane).getByRole('button', { name: /From To review · 1/ })).toBeInTheDocument();
    expect(within(pane).getByRole('button', { name: 'From Documents' })).toBeInTheDocument();
    await user.click(within(pane).getByRole('button', { name: /From To review/ }));
    await user.click(await within(pane).findByRole('button', { name: /dn-5534\.pdf/ }));
    expect(within(pane).getByRole('radio', { name: 'Delivery note' })).toBeChecked();
    await user.click(within(pane).getByRole('button', { name: 'Link' }));
    await waitFor(() => expect(calls.some((c) => c.method === 'POST' && c.path === '/v1/bills/b1/papers')).toBe(true));
    expect(calls.find((c) => c.method === 'POST' && c.path === '/v1/bills/b1/papers')?.body).toEqual({ receiptId: 'r1' });
    // The kind the reader found was kept: nothing was patched.
    expect(calls.some((c) => c.method === 'PATCH')).toBe(false);
  });
});
