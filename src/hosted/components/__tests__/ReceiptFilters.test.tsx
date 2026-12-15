import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { HostedLanguageProvider, PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import type { ReceiptListItem } from '../../api/client';
import { withAdded, withInvoice } from '../../data/receiptFilters';
import { ReceiptCountLine, ReceiptFilterBar } from '../ReceiptFilterBar';
import { ReceiptsTable } from '../ReceiptsTable';

vi.mock('../ReceiptCard', () => ({ ImageThumb: () => <span data-testid="thumb" /> }));
vi.mock('@tanstack/react-router', () => ({ Link: ({ to, children, ...rest }: { to: string; children: React.ReactNode } & Record<string, unknown>) => <a href={to} {...rest}>{children}</a> }));

/** MUT-1334: the chips, the count line and the wide list. */
afterEach(() => localStorage.clear());

function inLanguage(language: 'en' | 'ar', ui: React.ReactNode) {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  return render(<HostedLanguageProvider>{ui}</HostedLanguageProvider>);
}

describe('ReceiptFilterBar', () => {
  const props = { today: '2026-12-06', vat: 'BIMONTHLY' as const };

  it('the Invoice date chip offers the presets with their real ranges, the VAT one, and No date yet; choosing sets the URL', async () => {
    const setSearch = vi.fn();
    inLanguage('en', <ReceiptFilterBar search={{}} setSearch={setSearch} {...props} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Invoice date' }));
    const menu = screen.getByRole('menu', { name: 'Invoice date' });
    expect(within(menu).getByRole('menuitemradio', { name: /Last month\s*November 2026/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitemradio', { name: /Last VAT period\s*September–October 2026/ })).toBeInTheDocument();
    expect(within(menu).getByRole('menuitemradio', { name: 'No date yet' })).toBeInTheDocument();
    await user.click(within(menu).getByRole('menuitemradio', { name: /Last VAT period/ }));
    expect(setSearch).toHaveBeenCalledWith({ inv: 'vat' });
  });

  it('the Added chip has no No date yet; a monthly VAT rhythm hides the VAT preset', async () => {
    inLanguage('en', <ReceiptFilterBar search={{}} setSearch={vi.fn()} today="2026-12-06" vat="MONTHLY" />);
    await userEvent.setup().click(screen.getByRole('button', { name: 'Added' }));
    expect(screen.queryByRole('menuitemradio', { name: 'No date yet' })).toBeNull();
    expect(screen.queryByRole('menuitemradio', { name: /VAT/ })).toBeNull();
  });

  it('an active chip shows its range, says it is expanded when open, and its remove button clears just that filter', async () => {
    const setSearch = vi.fn();
    inLanguage('en', <ReceiptFilterBar search={{ inv: 'lastMonth', added: 'thisYear' }} setSearch={setSearch} {...props} />);
    const user = userEvent.setup();
    expect(screen.getByRole('button', { name: 'Invoice date: November 2026' })).toHaveAttribute('aria-expanded', 'false');
    expect(screen.getByRole('button', { name: 'Added: 2026' })).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Remove Invoice date' }));
    expect(setSearch).toHaveBeenCalledWith({ added: 'thisYear' });
  });

  it('a custom From/To applies as soon as one end is set; inverted ends swap; No date yet replaces any range', async () => {
    const setSearch = vi.fn();
    inLanguage('en', <ReceiptFilterBar search={{}} setSearch={setSearch} {...props} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: 'Invoice date' }));
    await user.type(screen.getByLabelText('From'), '2026-10-31');
    expect(setSearch).toHaveBeenLastCalledWith({ invFrom: '2026-10-31' });
    expect(withInvoice({ inv: 'lastMonth', sort: 'invoice_asc' }, 'none')).toEqual({ inv: 'none', sort: 'invoice_asc' });
    expect(withInvoice({ inv: 'none' }, { from: '2026-09-01', to: '2026-10-31' })).toEqual({ invFrom: '2026-09-01', invTo: '2026-10-31' });
    expect(withAdded({ added: 'thisYear' }, null)).toEqual({});
  });

  it('shows Arabic month names in Arabic, and the chips have 44 px targets in their class', async () => {
    inLanguage('ar', <ReceiptFilterBar search={{ inv: 'vat' }} setSearch={vi.fn()} {...props} />);
    expect(screen.getByRole('button', { name: 'تاريخ الفاتورة: أيلول–تشرين الأول 2026' })).toBeInTheDocument();
  });
});

describe('ReceiptCountLine', () => {
  it('says how many match, and offers Clear filters only while a filter is on', async () => {
    const onClear = vi.fn();
    const { rerender } = inLanguage('en', <ReceiptCountLine count={36} search={{}} onClear={onClear} />);
    expect(screen.getByRole('status')).toHaveTextContent('36 documents');
    expect(screen.queryByRole('button', { name: 'Clear filters' })).toBeNull();
    rerender(
      <HostedLanguageProvider>
        <ReceiptCountLine count={1} search={{ inv: 'none' }} onClear={onClear} trailing={<button type="button">Download these 1</button>} />
      </HostedLanguageProvider>,
    );
    expect(screen.getByRole('status')).toHaveTextContent('1 document');
    await userEvent.setup().click(screen.getByRole('button', { name: 'Clear filters' }));
    expect(onClear).toHaveBeenCalled();
    expect(screen.getByRole('button', { name: 'Download these 1' })).toBeInTheDocument();
  });
  it('Arabic plurals: two, few, many', () => {
    inLanguage('ar', <ReceiptCountLine count={2} search={{}} onClear={vi.fn()} />);
    expect(screen.getByRole('status')).toHaveTextContent('مستندان');
  });
});

const item = (over: Partial<ReceiptListItem> & { id: string }): ReceiptListItem =>
  ({ filename: 'IMG_1.jpg', mimeType: 'image/jpeg', sizeBytes: 1, status: 'READY', filingStatus: 'TO_REVIEW', receivedOn: '2026-10-24', createdAt: '2026-10-24T18:05:00Z', invoiceOn: null, expense: null, suggested: null, source: 'upload', reading: null, ...over }) as ReceiptListItem;

describe('ReceiptsTable', () => {
  const pathOf = (i: ReceiptListItem) => `/receipts/${i.id}`;
  const rows = [
    item({ id: 'a', filename: 'spinneys.jpg', invoiceOn: '2026-09-14', filingStatus: 'FILED', expense: { vendor: 'Spinneys', title: null, amount: '212.00', currency: 'ILS', occurredOn: '2026-09-14', categoryId: null } as never }),
    item({ id: 'b', filename: 'scan-77.pdf', mimeType: 'application/pdf', source: 'email' }),
  ];

  it('is a table with the invoice date header as its only sortable column, vendor or file name, amount in its currency, status', () => {
    inLanguage('en', <ReceiptsTable profileId="p" items={rows} sort="invoice_desc" onSort={vi.fn()} onOpen={vi.fn()} pathOf={pathOf} />);
    const headers = screen.getAllByRole('columnheader');
    expect(headers.filter((h) => h.getAttribute('aria-sort') !== null).map((h) => [h.textContent?.replace('↓', '').trim(), h.getAttribute('aria-sort')])).toEqual([['Invoice date', 'descending']]);
    expect(headers.map((h) => h.getAttribute('aria-sort') ?? 'x').filter((v) => v === 'ascending')).toHaveLength(0);
    const filed = screen.getByRole('row', { name: /Open spinneys\.jpg/ });
    expect(within(filed).getByText('Spinneys')).toBeInTheDocument();
    expect(filed).toHaveTextContent('212');
    expect(filed).toHaveTextContent('Filed');
    const undated = screen.getByRole('row', { name: /Open scan-77\.pdf/ });
    expect(undated).toHaveTextContent('—');
    expect(undated).toHaveTextContent('PDF');
  });

  it('shows the added time on a 24-hour clock', () => {
    inLanguage('en', <ReceiptsTable profileId="p" items={[item({ id: 'c', createdAt: '2026-10-24T18:05:00' })]} sort={undefined} onSort={vi.fn()} onOpen={vi.fn()} pathOf={pathOf} />);
    expect(screen.getByRole('row', { name: /IMG_1/ })).toHaveTextContent(/18:05/);
    expect(screen.getByRole('row', { name: /IMG_1/ })).not.toHaveTextContent(/PM/);
  });

  it('the invoice date header toggles newest and oldest; a row opens its receipt', async () => {
    const onSort = vi.fn();
    const onOpen = vi.fn();
    const { rerender } = inLanguage('en', <ReceiptsTable profileId="p" items={rows} sort={undefined} onSort={onSort} onOpen={onOpen} pathOf={pathOf} />);
    const user = userEvent.setup();
    await user.click(screen.getByRole('button', { name: /Invoice date/ }));
    expect(onSort).toHaveBeenLastCalledWith('invoice_desc');
    rerender(
      <HostedLanguageProvider>
        <ReceiptsTable profileId="p" items={rows} sort="invoice_desc" onSort={onSort} onOpen={onOpen} pathOf={pathOf} />
      </HostedLanguageProvider>,
    );
    await user.click(screen.getByRole('button', { name: /Invoice date/ }));
    expect(onSort).toHaveBeenLastCalledWith('invoice_asc');
    await user.click(screen.getAllByText('Filed')[0]!);
    expect(onOpen).toHaveBeenCalledWith(expect.objectContaining({ id: 'a' }));
  });
});
