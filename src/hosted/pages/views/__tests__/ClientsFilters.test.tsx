import { afterEach, beforeEach, expect, it, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, locationOf, me, ok, profile, renderPortal, stubApi } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';

/** MUT-2546: the Customers list's search and filters with the new navigation, all in the address. */
const id = (n: number) => `${String(n).repeat(8)}-1111-4111-8111-111111111111`;
const customer = (n: number, name: string, phone: string | null = null) => ({ id: id(n), organizationId: ORG_A, name, email: null, phone, notes: null, version: 1, createdAt: '2026-10-01T00:00:00.000Z', updatedAt: '2026-10-01T00:00:00.000Z' });
const line = (n: number, outstanding: string, overdue: string) => ({ customerId: id(n), outstanding, overdue, lastPaymentOn: null, status: overdue === '0.00' ? 'OUTSTANDING' : 'OVERDUE' });

function clients(search: string, features = ['portal_nav']) {
  const body = me([profile({ id: ORG_A, name: 'Rimal Studio', type: 'BUSINESS', writerOfRecord: null })]);
  body.user.features = features;
  stubApi({
    ...emptyProfileRoutes(),
    'GET /v1/me': () => ok(body),
    'GET /v1/customers': () => ok({ items: [customer(1, 'أحمد', '+972 54 123 4567'), customer(2, 'Late Co'), customer(3, 'Paid Co')], nextCursor: null }),
    'GET /v1/summaries/organization': () => ok({ asOf: '2026-12-24', currencies: [{ currency: 'ILS', outstanding: '30.00', overdue: '10.00', customers: [line(1, '20.00', '0.00'), line(2, '10.00', '10.00')] }] }),
  });
  return renderPortal(`/p/${ORG_A}/clients${search}`);
}
const names = async () => (await within(await screen.findByRole('table')).findAllByRole('link')).map((link) => link.textContent);
const tab = (name: RegExp) => screen.findByRole('tab', { name });

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
});
afterEach(() => vi.unstubAllGlobals());

it('who owes and who is late, counted, in the address', async () => {
  const { user, router } = clients('');
  expect(await names()).toEqual(['أحمد', 'Late Co', 'Paid Co']);
  await user.click(await tab(/^Owe money\D*2$/));
  await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/clients?state=owe`));
  expect(await names()).toEqual(['أحمد', 'Late Co']);
  await user.click(await tab(/^Late\D*1$/));
  await waitFor(async () => expect(await names()).toEqual(['Late Co']));
});

it('a filter set by a link is shown and can be cleared', async () => {
  const { user, router } = clients('?state=late&q=zzz');
  expect(await tab(/^Late/)).toHaveAttribute('aria-selected', 'true');
  expect(screen.getByPlaceholderText('Search clients')).toHaveValue('zzz');
  await user.click(await screen.findByRole('button', { name: 'Clear filters' }));
  await waitFor(() => expect(locationOf(router)).toBe(`/p/${ORG_A}/clients`));
  expect(await names()).toHaveLength(3);
});

it.each(['احمد', '054-123', '٠٥٤١٢٣'])('finds %s by any spelling or digits', async (q) => {
  clients(`?q=${encodeURIComponent(q)}`);
  expect(await names()).toEqual(['أحمد']);
});

it('off: no tabs, and the address’s state does nothing', async () => {
  clients('?state=late', []);
  expect(await names()).toHaveLength(3);
  expect(screen.queryByRole('tab', { name: /Owe money/ })).toBeNull();
});
