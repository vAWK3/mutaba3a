import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, ok, renderPortal } from '../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../i18n/HostedLanguageProvider';
import { BANK, M, PHONE, method, payList, waysPortal, type PortalOptions } from '../../components/payMethods/__tests__/payMethodsFixtures';
import { C1, CUSTOMERS, R1, RECEIVABLES, customer, page } from './fixtures';

/** MUT-2277: a customer's own ways, this send's ticks in Remind, and the statement's Copy link. */

const CLIENT = `/p/${ORG_A}/clients/${C1}`;
const OWED = `/p/${ORG_A}/receivables`;
const NOW = '2026-12-18T09:00:00.000Z';
const REMINDER_ID = '11111111-1111-4111-8111-111111111111';
const LIST = payList([BANK, PHONE, method('OFFICE', M.office, {}, { address: '12 HaKarmel St', city: 'Haifa', hours: null })]);
const ids = (...m: { id: string }[]) => m.map((x) => x.id);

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
  payMethodIds: ids(BANK, PHONE),
  payMethodsSource: 'business',
  ...over,
});

function portal(path: string, options: PortalOptions & { draft?: unknown; customerWays?: { custom: boolean; payMethodIds: string[]; shows: unknown[] } } = {}) {
  // The customer's own choice as the server keeps it: a PUT sets it, a DELETE clears it.
  let ways = options.customerWays ?? { custom: false, payMethodIds: ids(BANK, PHONE), shows: [] };
  const api = waysPortal({
    list: LIST,
    ...options,
    routes: {
      'GET /v1/customers': () => ok(page(CUSTOMERS)),
      'GET /v1/receivables': () => ok(page(RECEIVABLES)),
      [`GET /v1/customers/${C1}`]: () => ok(customer(C1, 'Al-Quds Bakery')),
      [`GET /v1/summaries/customers/${C1}`]: () => ok({ asOf: '2026-12-18', lastPaymentOn: null, currencies: [{ currency: 'ILS', outstanding: '1170.00', overdue: '1170.00', dueToday: '0.00', notYetDue: '0.00', unallocated: '0.00', status: 'OVERDUE', projects: [] }] }),
      [`GET /v1/customers/${C1}/pay-methods`]: () => ok(ways),
      [`PUT /v1/customers/${C1}/pay-methods`]: (r) => ok((ways = { custom: true, payMethodIds: (r.body as { payMethodIds: string[] }).payMethodIds, shows: [] })),
      [`DELETE /v1/customers/${C1}/pay-methods`]: () => {
        ways = { custom: false, payMethodIds: ids(BANK, PHONE), shows: [] };
        return new Response(null, { status: 204 });
      },
      [`POST /v1/customers/${C1}/reminders/draft`]: () => ok(options.draft ?? draft()),
      [`POST /v1/customers/${C1}/reminders`]: () => ok({ id: REMINDER_ID, remindedAt: NOW }),
      [`POST /v1/customer-reminders/${REMINDER_ID}/undo`]: () => new Response(null, { status: 204 }),
      [`GET /v1/customers/${C1}/statement-links`]: () => ok({ links: [] }),
      ...options.routes,
    },
  });
  return { ...renderPortal(path), api };
}
const calls = (api: ReturnType<typeof portal>['api'], method: string, pathname: string) => api.calls.filter((c) => c.method === method && c.url.pathname === pathname);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

describe('Customer page › Ways to pay', () => {
  it('the row says Default and names the ways; Different ticks a subset and saves it', async () => {
    const { user, api } = portal(CLIENT);
    const row = await screen.findByTestId('customer-ways-row');
    expect(row).toHaveTextContent('Default · Bank transfer · Phone');
    await user.click(row);
    const drawer = await screen.findByTestId('customer-ways-drawer');
    const ticks = within(drawer).getAllByRole('checkbox');
    ticks.forEach((tick) => expect(tick).toBeDisabled());
    await user.click(within(drawer).getByRole('tab', { name: 'Different for this customer' }));
    await waitFor(() => expect(calls(api, 'PUT', `/v1/customers/${C1}/pay-methods`)).toHaveLength(1));
    await user.click(await within(drawer).findByRole('checkbox', { name: 'Phone' }));
    await waitFor(() => expect(calls(api, 'PUT', `/v1/customers/${C1}/pay-methods`)).toHaveLength(2));
    expect(calls(api, 'PUT', `/v1/customers/${C1}/pay-methods`)[1]!.body).toEqual({ payMethodIds: [M.bank] });
  });

  it('a customer with their own choice resets to Default, with an Undo', async () => {
    const { user, api } = portal(CLIENT, { customerWays: { custom: true, payMethodIds: [M.bank], shows: [] } });
    await user.click(await screen.findByTestId('customer-ways-row'));
    const drawer = await screen.findByTestId('customer-ways-drawer');
    await user.click(within(drawer).getByRole('tab', { name: 'Default' }));
    await waitFor(() => expect(calls(api, 'DELETE', `/v1/customers/${C1}/pay-methods`)).toHaveLength(1));
    await user.click(await screen.findByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(calls(api, 'PUT', `/v1/customers/${C1}/pay-methods`)[0]!.body).toEqual({ payMethodIds: [M.bank] }));
  });

  it('a bookkeeper or accountant reads only: no segment control, ticks disabled', async () => {
    const { user } = portal(CLIENT, { owned: false });
    await user.click(await screen.findByTestId('customer-ways-row'));
    const drawer = await screen.findByTestId('customer-ways-drawer');
    expect(within(drawer).getByText('Read only')).toBeInTheDocument();
    expect(within(drawer).queryByRole('tab')).not.toBeInTheDocument();
  });

  it('shows no row while the flag is off', async () => {
    portal(CLIENT, { features: ['customer_reminders'], listStatus: 404 });
    await screen.findAllByText('Al-Quds Bakery');
    expect(screen.queryByTestId('customer-ways-row')).not.toBeInTheDocument();
  });
});

describe('Remind › Ways to pay in this send', () => {
  const openRemind = async (user: ReturnType<typeof portal>['user']) => {
    await user.click(await screen.findByRole('button', { name: 'Remind Al-Quds Bakery' }));
    return screen.findByRole('dialog', { name: 'Remind Al-Quds Bakery' });
  };

  it('shows a chip per way, ticked as the draft resolved them; the message says View and pay', async () => {
    const { user } = portal(OWED);
    const dialog = await openRemind(user);
    const chips = await within(dialog).findByTestId('request-ways');
    expect(within(chips).getByRole('button', { name: 'Bank transfer' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(chips).getByRole('button', { name: 'Phone' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(chips).getByRole('button', { name: 'Office' })).toHaveAttribute('aria-pressed', 'false');
    expect((within(dialog).getByRole('textbox') as HTMLTextAreaElement).value).toContain('View and pay: https://app.test/s#abc');
  });

  it('unticking a way names the ticks in the record, keeps a Statement line when none remain, and reports has_pay_methods', async () => {
    const { user, api } = portal(OWED);
    const dialog = await openRemind(user);
    const chips = await within(dialog).findByTestId('request-ways');
    await user.click(within(chips).getByRole('button', { name: 'Bank transfer' }));
    await user.click(within(chips).getByRole('button', { name: 'Phone' }));
    expect(within(chips).getByText('No ways to pay in this send')).toBeInTheDocument();
    expect((within(dialog).getByRole('textbox') as HTMLTextAreaElement).value).toContain('Statement: https://app.test/s#abc');
    await user.click(within(dialog).getByTestId('remind-copy'));
    await waitFor(() => expect(calls(api, 'POST', `/v1/customers/${C1}/reminders`)).toHaveLength(1));
    expect(calls(api, 'POST', `/v1/customers/${C1}/reminders`)[0]!.body).toEqual({ currency: 'ILS', channel: 'copy', language: 'en', surface: 'portal', payMethodIds: [] });
  });

  it('an unchanged send names no ticks (it follows the customer, then the business)', async () => {
    const { user, api } = portal(OWED);
    const dialog = await openRemind(user);
    await within(dialog).findByTestId('request-ways');
    await user.click(within(dialog).getByTestId('remind-copy'));
    await waitFor(() => expect(calls(api, 'POST', `/v1/customers/${C1}/reminders`)).toHaveLength(1));
    expect(calls(api, 'POST', `/v1/customers/${C1}/reminders`)[0]!.body).toEqual({ currency: 'ILS', channel: 'copy', language: 'en', surface: 'portal' });
  });

  it('nothing set up: a quiet + Ways to pay swaps the body to the pane, and Done returns to the message', async () => {
    const { user } = portal(OWED, { list: payList([]), draft: draft({ payMethodIds: [], payMethodsSource: 'none' }) });
    const dialog = await openRemind(user);
    expect((within(dialog).getByRole('textbox') as HTMLTextAreaElement).value).toContain('Statement: https://app.test/s#abc');
    await user.click(await within(dialog).findByTestId('add-ways-to-pay'));
    expect(await within(dialog).findByTestId('pay-methods-pane')).toBeInTheDocument();
    expect(within(dialog).queryByRole('textbox')).not.toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Done' }));
    expect(await within(dialog).findByRole('textbox')).toBeInTheDocument();
  });

  it('shows no ways row on a profile that has none (flag off): the message keeps Statement', async () => {
    const { user } = portal(OWED, { features: ['customer_reminders'], listStatus: 404, draft: draft({ payMethodIds: undefined, payMethodsSource: undefined }) });
    const dialog = await openRemind(user);
    await within(dialog).findByRole('textbox');
    expect(within(dialog).queryByTestId('request-ways')).not.toBeInTheDocument();
    expect((within(dialog).getByRole('textbox') as HTMLTextAreaElement).value).toContain('Statement: https://app.test/s#abc');
  });
});

describe('Statement › Copy link', () => {
  const LINK = { id: '99999999-9999-4999-8999-999999999999', currency: 'ILS', language: 'en', url: 'https://portal.example.test/s#tok3n', createdAt: '2026-11-22T10:00:00.000Z', openCount: 0, lastOpenedAt: null };

  it('Copy link stores this send’s ticks on the link, then copies it', async () => {
    const { user, api } = portal(`${CLIENT}?statement=true`, {
      routes: { [`GET /v1/customers/${C1}/statement-links`]: () => ok({ links: [LINK] }), [`POST /v1/customers/${C1}/statement-links`]: () => ok(LINK) },
    });
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    const chips = await within(dialog).findByTestId('request-ways');
    await user.click(within(chips).getByRole('button', { name: 'Phone' }));
    await user.click(await within(dialog).findByRole('button', { name: 'Copy link' }));
    await waitFor(() => expect(calls(api, 'POST', `/v1/customers/${C1}/statement-links`)).toHaveLength(1));
    expect(calls(api, 'POST', `/v1/customers/${C1}/statement-links`)[0]!.body).toEqual({ currency: 'ILS', language: 'en', payMethodIds: [M.bank] });
    expect(await navigator.clipboard.readText()).toBe(LINK.url);
  });
});
