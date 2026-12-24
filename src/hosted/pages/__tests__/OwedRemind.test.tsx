import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, me, ok, profile, renderPortal, stubApi } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { C1, C2, CUSTOMERS, P2, R1, R2, RECEIVABLES, customer, page, receivable } from './fixtures';

/** MUT-2212: Remind on a late Owed row: the drawer, the message, the record at the tap, the ask-first line, the flag off. */

const OWED = `/p/${ORG_A}/receivables`;
const NOW = '2026-12-18T09:00:00.000Z';

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

const draft = (over: Record<string, unknown> = {}) => ({
  customerName: 'Al-Quds Bakery',
  contact: { email: 'a@b.test', whatsapp: '972501234567' },
  language: 'en',
  currency: 'ILS',
  items: [{ receivableId: R1, documentType: 'TAX_INVOICE', documentNumber: '1042', dueDate: '2026-10-01', daysLate: 78, outstanding: '1170.00' }],
  statementUrl: 'https://app.test/s#abc',
  lastRemindedAt: null,
  lastChannel: null,
  askFirst: false,
  ...over,
});

function portal(options: { on?: boolean; draft?: unknown; receivables?: typeof RECEIVABLES } = {}) {
  const person = me([profile({ writerOfRecord: null, owned: true, type: 'BUSINESS', access: { payments: 'read-write', expenses: 'read-write', capture: 'read-write' }, income: { received: true, owed: true, customer: 'required', owedNeedsMatter: false } })]);
  person.user.features = options.on === false ? [] : ['customer_reminders'];
  const api = stubApi({
    'GET /v1/me': () => ok(person),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/receivables': () => ok(page(options.receivables ?? RECEIVABLES)),
    [`GET /v1/customers/${C1}`]: () => ok(customer(C1, 'Al-Quds Bakery')),
    [`GET /v1/summaries/customers/${C1}`]: () => ok({ asOf: '2026-12-18', lastPaymentOn: null, currencies: [{ currency: 'ILS', outstanding: '1170.00', overdue: '1170.00', dueToday: '0.00', notYetDue: '0.00', unallocated: '0.00', status: 'OVERDUE', projects: [] }] }),
    [`POST /v1/customers/${C1}/reminders/draft`]: () => ok(options.draft ?? draft()),
    [`POST /v1/customers/${C1}/reminders`]: () => ok({ id: '11111111-1111-4111-8111-111111111111', remindedAt: NOW }),
    'POST /v1/customer-reminders/11111111-1111-4111-8111-111111111111/undo': () => new Response(null, { status: 204 }),
  });
  return { ...renderPortal(OWED), api };
}

describe('Remind from Owed', () => {
  it('opens the drawer, copies the message and records the send once', async () => {
    const { user, api } = portal();
    await user.click(await screen.findByRole('button', { name: 'Remind Al-Quds Bakery' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remind Al-Quds Bakery' });
    const text = (await within(dialog).findByRole('textbox')) as HTMLTextAreaElement;
    expect(text.value).toContain('Hello Al-Quds,');
    expect(text.value).toContain('Tax invoice 1042');
    expect(text.value).toContain('Statement: https://app.test/s#abc');
    await user.click(within(dialog).getByTestId('remind-copy'));
    await waitFor(() => expect(api.calls.filter((c) => c.method === 'POST' && c.url.pathname === `/v1/customers/${C1}/reminders`)).toHaveLength(1));
    const recorded = api.calls.find((c) => c.method === 'POST' && c.url.pathname === `/v1/customers/${C1}/reminders`)!;
    expect(recorded.body).toEqual({ currency: 'ILS', channel: 'copy', language: 'en', surface: 'portal' });
    expect(await navigator.clipboard.readText()).toContain('Hello Al-Quds,');
    expect(await screen.findByText('Message copied')).toBeInTheDocument();
  });

  it('asks once in place when they were reminded in the last 7 days', async () => {
    const { user, api } = portal({ draft: draft({ askFirst: true, lastRemindedAt: '2026-12-15T09:00:00.000Z', lastChannel: 'whatsapp' }) });
    await user.click(await screen.findByRole('button', { name: 'Remind Al-Quds Bakery' }));
    const dialog = await screen.findByRole('dialog', { name: 'Remind Al-Quds Bakery' });
    await within(dialog).findByRole('textbox');
    await user.click(within(dialog).getByTestId('remind-copy'));
    expect(await within(dialog).findByText(/You reminded them \d+ days? ago on WhatsApp\. Remind again\?/)).toBeInTheDocument();
    expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === `/v1/customers/${C1}/reminders`)).toBe(false);
    await user.click(within(dialog).getByTestId('remind-again'));
    await waitFor(() => expect(api.calls.some((c) => c.method === 'POST' && c.url.pathname === `/v1/customers/${C1}/reminders`)).toBe(true));
  });

  it('MUT-409: a future Owed reads Not yet due in the list and takes no Remind', async () => {
    portal({ receivables: [{ ...receivable(R2, C2, P2, '585.00', 'PENDING', '2027-02-15'), origin: 'ADJUSTMENT', postingDate: '2027-01-15' }] });
    expect(await screen.findByText('Not yet due')).toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /^Remind / })).not.toBeInTheDocument();
  });

  it('shows no Remind while the flag is off', async () => {
    portal({ on: false });
    await screen.findAllByText('Al-Quds Bakery');
    expect(screen.queryByRole('button', { name: /^Remind / })).not.toBeInTheDocument();
  });
});
