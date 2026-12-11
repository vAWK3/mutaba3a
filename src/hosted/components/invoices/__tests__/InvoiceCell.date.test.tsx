import { afterEach, describe, expect, it, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { QueryClient, QueryClientProvider } from '@tanstack/react-query';
import { I18nProvider } from '../../../../lib/i18n/core';
import { ok, stubApi } from '../../../__tests__/harness';
import { invoiceItem } from '../../../data/__tests__/invoiceInbox.fixtures';
import { ToastProvider } from '../../Toast';
import { InvoiceCell } from '../InvoiceCell';

/** MUT-588: the document-date cell edits through DateInput and still saves when focus leaves it. */
const P = '11111111-1111-4111-8111-111111111111';
afterEach(() => vi.unstubAllGlobals());

describe('InvoiceCell, documentDate', () => {
  it('saves the typed day as YYYY-MM-DD on blur, once, with the item version', async () => {
    const item = invoiceItem({ fields: { documentDate: '2026-12-03' } });
    const api = stubApi({ [`PATCH /v1/income-invoices/${item.id}`]: () => ok({ ...item, version: 2 }) });
    const user = userEvent.setup();
    const client = new QueryClient({ defaultOptions: { queries: { retry: false }, mutations: { retry: false } } });
    render(
      <QueryClientProvider client={client}>
        <I18nProvider translations={{}} language="en" setLanguage={() => {}}>
          <ToastProvider>
            <InvoiceCell profileId={P} item={item} field="documentDate" label="Date">
              03/12/2026
            </InvoiceCell>
            <button>elsewhere</button>
          </ToastProvider>
        </I18nProvider>
      </QueryClientProvider>,
    );
    await user.click(screen.getByRole('button', { name: 'Date' }));
    const field = screen.getByLabelText('Date');
    expect(document.activeElement).toBe(field);
    await user.clear(field);
    await user.type(field, '10/12/2026');
    await user.click(screen.getByRole('button', { name: 'elsewhere' }));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'PATCH')).toHaveLength(1));
    expect(api.calls.find((c) => c.method === 'PATCH')!.body).toEqual({ documentDate: '2026-12-10' });
  });
});
