import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { screen, within } from '@testing-library/react';
import { fail, ok, renderPortal, stubApi, type Handler } from '../../../__tests__/harness';

/** MUT-2276 (epic MUT-2274): the statement page's "Ways to pay" section, its jump button and its beacon. */

const TOKEN = 'q7Kd2Xr9pLmA4tZ0bN3wYe';

const BANK = { kind: 'BANK_TRANSFER', bankCode: '12', bankName: null, branchCode: '600', accountNumber: '123456', holderName: 'Nour Design', iban: 'IL620108000000099999999' };
const LINK = { kind: 'PAY_LINK', url: 'https://pay.example.com/nour' };
const PHONE = { kind: 'PHONE', phone: '052-123 4567' };
const OFFICE = { kind: 'OFFICE', address: '12 HaKarmel St', city: 'Haifa', hours: 'Sun-Thu 9-17' };
const CHEQUE = { kind: 'CHEQUE', payee: 'Nour Design Ltd' };
const CASH = { kind: 'CASH' };

const statement = (pay: unknown, language = 'en') => ({
  language,
  business: { name: 'Nour Design Studio', idLine: null, address: '12 HaKarmel St, Haifa', logo: null },
  client: { name: 'Horizon Ltd' },
  currency: 'ILS',
  asOf: '2026-11-30',
  opening: '0.00',
  closing: '₪4,500.00',
  inCredit: false,
  truncatedBefore: false,
  lines: [],
  ...(pay === undefined ? {} : { pay }),
});

function routes(pay: unknown, language = 'en', extra: Record<string, Handler> = {}): Record<string, Handler> {
  return {
    'GET /v1/me': () => fail(401, 'UNAUTHENTICATED'),
    'POST /v1/statement-links/view': () => ok(statement(pay, language)),
    'POST /v1/statement-links/pay-event': () => new Response(null, { status: 204 }),
    ...extra,
  };
}

const events = (api: ReturnType<typeof stubApi>) => api.calls.filter((c) => c.url.pathname === '/v1/statement-links/pay-event').map((c) => c.body);
const clip = () => navigator.clipboard.readText();

beforeEach(() => {
  sessionStorage.clear();
  vi.stubGlobal('matchMedia', (query: string) => ({ matches: query.includes('reduce'), media: query, addEventListener: () => {}, removeEventListener: () => {} }));
});
afterEach(() => vi.unstubAllGlobals());

describe('Ways to pay on the statement page', () => {
  it.each([[null], [{ methods: [] }], [undefined]])('shows no section and no jump button when pay is %j', async (pay) => {
    const api = stubApi(routes(pay));
    renderPortal(`/s#${TOKEN}`);
    expect(await screen.findByRole('heading', { name: 'Statement' })).toBeInTheDocument();
    expect(screen.queryByText('Ways to pay')).not.toBeInTheDocument();
    expect(screen.queryByRole('button', { name: /Ways to pay/ })).not.toBeInTheDocument();
    expect(events(api)).toEqual([]);
  });

  it('renders every method in the business order, with a jump button at the top', async () => {
    stubApi(routes({ methods: [LINK, BANK, CHEQUE, CASH, PHONE, OFFICE] }));
    renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'Ways to pay' });
    expect(screen.getByRole('button', { name: 'Ways to pay ↓' })).toBeInTheDocument();
    const cards = within(section).getAllByRole('listitem').filter((li) => li.hasAttribute('data-kind'));
    expect(cards.map((c) => c.getAttribute('data-kind'))).toEqual(['PAY_LINK', 'BANK_TRANSFER', 'CHEQUE', 'CASH', 'PHONE', 'OFFICE']);
  });

  it('shows the bank fields, each with its own Copy, and Copy all as one formatted block', async () => {
    const api = stubApi(routes({ methods: [BANK] }));
    const { user } = renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'Ways to pay' });
    expect(within(section).getByText('Account number')).toBeInTheDocument();
    expect(within(section).getByText('123456')).toBeInTheDocument();
    expect(within(section).getByText('IL620108000000099999999')).toBeInTheDocument();
    expect(within(section).getByText('Nour Design')).toBeInTheDocument();
    await user.click(within(section).getByRole('button', { name: 'Copy account number' }));
    expect(await clip()).toBe('123456');
    expect(within(section).getByRole('button', { name: 'Copy account number' })).toHaveTextContent('Copied');
    await user.click(within(section).getByRole('button', { name: 'Copy all' }));
    expect(await clip()).toBe(['Bank: Hapoalim 12', 'Branch: 600', 'Account number: 123456', 'Account holder: Nour Design', 'IBAN: IL620108000000099999999'].join('\n'));
    expect(events(api)).toEqual([
      { token: TOKEN, event: 'opened' },
      { token: TOKEN, event: 'used', method: 'bank', action: 'copy' },
      { token: TOKEN, event: 'used', method: 'bank', action: 'copy_all' },
    ]);
  });

  it('leaves out an IBAN that is not set', async () => {
    stubApi(routes({ methods: [{ ...BANK, iban: null }] }));
    renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'Ways to pay' });
    expect(within(section).queryByText('IBAN')).not.toBeInTheDocument();
  });

  it('opens the payment link in a new tab, safely, and refuses anything but https', async () => {
    const api = stubApi(routes({ methods: [LINK, { kind: 'PAY_LINK', url: 'javascript:alert(1)' }] }));
    const { user } = renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'Ways to pay' });
    const links = within(section).getAllByRole('link', { name: 'Pay' });
    expect(links).toHaveLength(1);
    expect(links[0]).toHaveAttribute('href', 'https://pay.example.com/nour');
    expect(links[0]).toHaveAttribute('target', '_blank');
    expect(links[0]).toHaveAttribute('rel', 'noopener noreferrer');
    links[0]!.addEventListener('click', (e) => e.preventDefault());
    await user.click(links[0]!);
    expect(events(api)).toContainEqual({ token: TOKEN, event: 'used', method: 'pay_link', action: 'open' });
  });

  it('phone is a tel: link; office has Maps and its hours; cheque copies the payee; cash says At the office', async () => {
    const api = stubApi(routes({ methods: [PHONE, OFFICE, CHEQUE, CASH] }));
    const { user } = renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'Ways to pay' });
    const call = within(section).getByRole('link', { name: 'Call' });
    expect(call).toHaveAttribute('href', 'tel:0521234567');
    const maps = within(section).getByRole('link', { name: 'Open in Maps' });
    expect(maps).toHaveAttribute('href', 'https://www.google.com/maps/search/?api=1&query=12%20HaKarmel%20St%2C%20Haifa');
    expect(maps).toHaveAttribute('rel', 'noopener noreferrer');
    expect(within(section).getByText('Sun-Thu 9-17')).toBeInTheDocument();
    for (const link of [call, maps]) link.addEventListener('click', (e) => e.preventDefault());
    await user.click(call);
    await user.click(maps);
    await user.click(within(section).getByRole('button', { name: 'Copy payee' }));
    expect(await clip()).toBe('Nour Design Ltd');
    expect(within(section).getByText('At the office')).toBeInTheDocument();
    expect(events(api).slice(1)).toEqual([
      { token: TOKEN, event: 'used', method: 'phone', action: 'call' },
      { token: TOKEN, event: 'used', method: 'office', action: 'maps' },
      { token: TOKEN, event: 'used', method: 'cheque', action: 'copy' },
    ]);
  });

  it('cash shows the address only when Office is not shown', async () => {
    stubApi(routes({ methods: [CASH] }, 'en', { 'POST /v1/statement-links/view': () => ok(statement({ methods: [CASH] })) }));
    renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'Ways to pay' });
    expect(within(section).getByText('At the office')).toBeInTheDocument();
    expect(within(section).getByText('12 HaKarmel St, Haifa')).toBeInTheDocument();
  });

  it('posts opened once, never a replay or analytics script', async () => {
    const api = stubApi(routes({ methods: [PHONE] }));
    renderPortal(`/s#${TOKEN}`);
    await screen.findByRole('region', { name: 'Ways to pay' });
    expect(events(api)).toEqual([{ token: TOKEN, event: 'opened' }]);
  });

  it('a failing beacon never disturbs the page', async () => {
    stubApi(routes({ methods: [PHONE] }, 'en', { 'POST /v1/statement-links/pay-event': () => fail(500, 'INTERNAL') }));
    renderPortal(`/s#${TOKEN}`);
    expect(await screen.findByRole('region', { name: 'Ways to pay' })).toBeInTheDocument();
  });

  it('speaks Arabic right to left, with numbers isolated left to right', async () => {
    stubApi(routes({ methods: [BANK, PHONE] }, 'ar'));
    renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'طرق الدفع' });
    expect(section.closest('[dir]')).toHaveAttribute('dir', 'rtl');
    expect(screen.getByRole('button', { name: 'طرق الدفع ↓' })).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'نسخ رقم الحساب' })).toBeInTheDocument();
    expect(within(section).getByText('123456').closest('bdi')).not.toBeNull();
    expect(within(section).getByRole('link', { name: 'اتصال' })).toBeInTheDocument();
  });

  it('speaks Hebrew', async () => {
    stubApi(routes({ methods: [BANK, OFFICE] }, 'he'));
    renderPortal(`/s#${TOKEN}`);
    const section = await screen.findByRole('region', { name: 'דרכי תשלום' });
    expect(within(section).getByRole('button', { name: 'העתקת הכל' })).toBeInTheDocument();
    expect(within(section).getByRole('button', { name: 'העתקת מספר חשבון' })).toBeInTheDocument();
    expect(within(section).getByText('שם המוטב')).toBeInTheDocument();
    expect(within(section).getByRole('link', { name: 'פתיחה במפות' })).toBeInTheDocument();
  });

  it('the jump button scrolls to the section', async () => {
    const scrolled = vi.fn();
    Element.prototype.scrollIntoView = scrolled;
    stubApi(routes({ methods: [PHONE] }));
    const { user } = renderPortal(`/s#${TOKEN}`);
    await user.click(await screen.findByRole('button', { name: 'Ways to pay ↓' }));
    expect(scrolled).toHaveBeenCalled();
  });
});
