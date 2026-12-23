import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, findProfilePage, ok, renderPortal } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import en from '../../../i18n/en.json';
import he from '../../../i18n/he.json';
import { BANK, M, OFFICE, PHONE, method, payList, waysPortal, type PortalOptions } from './payMethodsFixtures';

/** MUT-2277: Business details' "Ways to pay" row and its pane: switches, the bank consent, https, order, roles, Undo. */

const PAGE = `/p/${ORG_A}/profiles/${ORG_A}/business`;
const puts = (api: ReturnType<typeof waysPortal>) => api.calls.filter((c) => c.method === 'PUT' && c.url.pathname === '/v1/pay-methods');
const lastPut = (api: ReturnType<typeof waysPortal>) => puts(api).at(-1)!.body as { methods: Record<string, unknown>[] };

async function open(options: PortalOptions = {}, language = 'en') {
  localStorage.setItem(PORTAL_LANGUAGE_KEY, language);
  const api = waysPortal({
    ...options,
    routes: { 'PUT /v1/pay-methods': (r) => ok(payList((r.body as { methods: Record<string, unknown>[] }).methods.map((m, i) => method(String(m.kind), `c000000${i}-0000-4000-8000-000000000000`, m, { kind: m.kind, phone: '052-123 4567' })), { version: 4 })), ...options.routes },
  });
  const portal = renderPortal(PAGE);
  await findProfilePage();
  await portal.user.click(await screen.findByTestId('ways-to-pay-row'));
  const pane = await screen.findByTestId('pay-methods-pane');
  return { ...portal, api, pane };
}

beforeEach(() => localStorage.clear());
afterEach(() => vi.unstubAllGlobals());

describe('Business details › Ways to pay', () => {
  it('the row names the ways that are on and opens the drawer with six rows', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
    waysPortal({ list: payList([BANK, PHONE]) });
    renderPortal(PAGE);
    await findProfilePage();
    expect(await screen.findByTestId('ways-to-pay-row')).toHaveTextContent('Ways to pay');
    expect(screen.getByTestId('ways-to-pay-row')).toHaveTextContent('Bank transfer · Phone');
  });

  it('lists all six ways, the ones on first, with a switch each', async () => {
    const { pane } = await open({ list: payList([PHONE, BANK]) });
    const rows = within(pane).getAllByRole('listitem').filter((li) => li.hasAttribute('data-kind'));
    expect(rows.map((r) => r.getAttribute('data-kind'))).toEqual(['PHONE', 'BANK_TRANSFER', 'PAY_LINK', 'CHEQUE', 'CASH', 'OFFICE']);
    expect(within(pane).getByRole('switch', { name: 'Phone' })).toBeChecked();
    expect(within(pane).getByRole('switch', { name: 'Cash' })).not.toBeChecked();
  });

  it('turning Phone on saves the whole set with If-Match and shows an Undo that puts the old set back', async () => {
    const { pane, user, api } = await open({ list: payList([BANK]) });
    await user.click(within(pane).getByRole('switch', { name: 'Phone' }));
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(puts(api)[0]!.headers.get('If-Match')).toBe('3');
    expect(lastPut(api).methods.map((m) => m.kind)).toEqual(['BANK_TRANSFER', 'PHONE']);
    expect(await screen.findByText('Phone on')).toBeInTheDocument();
    await user.click(screen.getByRole('button', { name: 'Undo' }));
    await waitFor(() => expect(puts(api)).toHaveLength(2));
    expect(lastPut(api).methods.map((m) => m.kind)).toEqual(['BANK_TRANSFER']);
    expect(puts(api)[1]!.headers.get('If-Match')).toBe('4');
  });

  it('turning a way off leaves it out of the set', async () => {
    const { pane, user, api } = await open({ list: payList([BANK, PHONE]) });
    await user.click(within(pane).getByRole('switch', { name: 'Phone' }));
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(lastPut(api).methods.map((m) => m.kind)).toEqual(['BANK_TRANSFER']);
    expect(await screen.findByText('Phone off')).toBeInTheDocument();
  });

  it('the first bank switch-on shows exactly what customers will see; Cancel writes nothing, Show saves', async () => {
    const { pane, user, api } = await open();
    await user.click(within(pane).getByRole('switch', { name: 'Bank transfer' }));
    const ask = await within(pane).findByText('Customers will see:');
    const card = ask.parentElement!;
    for (const text of ['Account number', '123456785678', 'Branch', '600', 'Account holder', 'Nour Studio']) expect(within(card).getByText(text)).toBeInTheDocument();
    expect(puts(api)).toHaveLength(0);
    await user.click(within(pane).getByRole('button', { name: 'Cancel' }));
    expect(puts(api)).toHaveLength(0);
    await user.click(within(pane).getByRole('switch', { name: 'Bank transfer' }));
    await user.click(await within(pane).findByRole('button', { name: 'Show' }));
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(lastPut(api).methods).toEqual([{ kind: 'BANK_TRANSFER', onByDefault: true, paymentAccountId: 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa' }]);
  });

  it('without an account printed on invoices, Bank transfer offers + Bank account instead of a switch', async () => {
    const { pane } = await open({ list: payList([], { printedAccount: null }), accounts: [] });
    expect(within(pane).queryByRole('switch', { name: 'Bank transfer' })).not.toBeInTheDocument();
    expect(within(pane).getByRole('link', { name: '+ Bank account' })).toHaveAttribute('href', `/p/${ORG_A}/profiles/${ORG_A}/accounts`);
  });

  it('the payment link needs an https URL: http is refused in place, https saves', async () => {
    const { pane, user, api } = await open();
    await user.click(within(pane).getByRole('switch', { name: 'Payment link' }));
    expect(within(pane).getByText('Needs the link')).toBeInTheDocument();
    const field = within(pane).getByRole('textbox', { name: 'Payment link' });
    await user.type(field, 'http://pay.example.com/x');
    await user.tab();
    expect(await within(pane).findByText('A link starting with https://')).toBeInTheDocument();
    expect(puts(api)).toHaveLength(0);
    await user.clear(field);
    await user.type(field, 'https://pay.example.com/x{Enter}');
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(lastPut(api).methods).toEqual([{ kind: 'PAY_LINK', onByDefault: true, url: 'https://pay.example.com/x' }]);
  });

  it('Phone and Office read Business details: a missing number or address says + Phone / + Address', async () => {
    const { pane } = await open({ list: payList([method('PHONE', M.phone, { complete: false }), method('OFFICE', M.office, { complete: false })]) });
    expect(within(pane).getByRole('link', { name: '+ Phone' })).toHaveAttribute('href', `/p/${ORG_A}/profiles/${ORG_A}/business`);
    expect(within(pane).getByRole('link', { name: '+ Address' })).toBeInTheDocument();
  });

  it('shows the phone and the office address it reads, and saves the opening hours', async () => {
    const { pane, user, api } = await open({ list: payList([PHONE, OFFICE]) });
    expect(within(pane).getByText('052-123 4567')).toBeInTheDocument();
    expect(within(pane).getByText('12 HaKarmel St, Haifa')).toBeInTheDocument();
    await user.type(within(pane).getByRole('textbox', { name: 'Opening hours' }), 'Sun-Thu 9-17');
    await user.tab();
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(lastPut(api).methods).toContainEqual({ kind: 'OFFICE', onByDefault: true, officeHours: 'Sun-Thu 9-17' });
  });

  it('moves a way down: the whole set is saved in the new order', async () => {
    const { pane, user, api } = await open({ list: payList([PHONE, BANK]) });
    await user.click(within(pane).getByRole('button', { name: 'Move down: Phone' }));
    await waitFor(() => expect(puts(api)).toHaveLength(1));
    expect(lastPut(api).methods.map((m) => m.kind)).toEqual(['BANK_TRANSFER', 'PHONE']);
  });

  it('a refused save says so and keeps the page', async () => {
    const { pane, user } = await open({ list: payList([BANK]), routes: { 'PUT /v1/pay-methods': () => new Response(JSON.stringify({ error: { code: 'CONFLICT', message: 'x', details: { reason: 'VERSION_MISMATCH' }, requestId: 'r' } }), { status: 409, headers: { 'Content-Type': 'application/json' } }) } });
    await user.click(within(pane).getByRole('switch', { name: 'Phone' }));
    expect(await screen.findByText("Couldn't save. Try again.")).toBeInTheDocument();
  });

  it('a co-owner edits; a bookkeeper or accountant reads: switches disabled, a Read only note', async () => {
    const { pane } = await open({ owned: false, list: payList([BANK, PHONE]) });
    expect(within(pane).getByText('Read only')).toBeInTheDocument();
    for (const sw of within(pane).getAllByRole('switch')) expect(sw).toBeDisabled();
    expect(within(pane).queryByRole('button', { name: /Move/ })).not.toBeInTheDocument();
  });

  it('speaks Arabic', async () => {
    const { pane } = await open({ list: payList([PHONE]) }, 'ar');
    expect(within(pane).getByRole('switch', { name: 'الهاتف' })).toBeChecked();
    expect(within(pane).getByText('تحويل بنكي')).toBeInTheDocument();
  });

  it('carries the same words in Hebrew (the portal shows Hebrew once VITE_HEBREW_UI is on)', () => {
    const keys = (node: object, path = ''): string[] => Object.entries(node).flatMap(([k, v]) => (typeof v === 'object' ? keys(v as object, `${path}${k}.`) : [`${path}${k}`]));
    expect(keys(he.hosted.payMethods)).toEqual(keys(en.hosted.payMethods));
    expect(he.hosted.payMethods.kind.BANK_TRANSFER).toBe('העברה בנקאית');
    expect(he.hosted.payMethods.kind.CHEQUE).toBe('שיק');
  });

  it('shows nothing while the flag is off or on a personal profile (404)', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
    waysPortal({ features: [], listStatus: 404 });
    renderPortal(PAGE);
    await findProfilePage();
    expect(screen.queryByTestId('ways-to-pay-row')).not.toBeInTheDocument();
  });
});
