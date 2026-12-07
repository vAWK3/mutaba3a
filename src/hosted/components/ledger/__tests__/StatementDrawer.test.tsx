import { describe, it, expect, beforeEach, afterEach, vi } from 'vitest';
import { screen, waitFor, within } from '@testing-library/react';
import { ORG_A, emptyProfileRoutes, fail, locationOf, me, never, ok, profile, renderPortal, stubApi, type Handler, type StubRequest } from '../../../__tests__/harness';
import { PORTAL_LANGUAGE_KEY } from '../../../i18n/HostedLanguageProvider';
import { saveBlobAs } from '../../../data/download';
import { fetchFullStatement, StatementTooLargeError } from '../../../data/statementExport';
import { C1, CUSTOMERS, P1, PROJECTS, page } from '../../../pages/__tests__/fixtures';

vi.mock('../../../data/download', async (importOriginal) => ({ ...(await importOriginal<typeof import('../../../data/download')>()), saveBlobAs: vi.fn() }));
vi.mock('../../../data/statementExport', async (importOriginal) => {
  const actual = await importOriginal<typeof import('../../../data/statementExport')>();
  return { ...actual, fetchFullStatement: vi.fn(actual.fetchFullStatement) };
});

/** MUT-9: the client statement download: a drawer over the ledger card (`?statement=true`), a CSV built on the device. */

const STATEMENT = `GET /v1/customers/${C1}/statement`;
const line = (o: Record<string, unknown>) => ({ projectId: null, debit: '0.00', credit: '0.00', documents: [], due: null, number: null, ...o });
const CLOSING: Record<string, string> = { ILS: '1200.00', USD: '300.00' };

/** One ILS charge in a matter and one payment; USD has one charge. Echoes the range the way the server does. */
const statementHandler: Handler = (r: StubRequest) => {
  const currency = r.url.searchParams.get('currency')!;
  const from = r.url.searchParams.get('from');
  const to = r.url.searchParams.get('to');
  const lines =
    currency === 'ILS'
      ? [
          line({ id: 'a', kind: 'CHARGE', date: '2026-10-03', number: 'CHG-7', debit: '1700.00', runningBalance: '1700.00', projectId: P1, receivableId: 'ra', origin: { type: 'ADJUSTMENT', title: 'تعديل, "خاص"' }, outstanding: '1200.00' }),
          line({ id: 'b', kind: 'PAYMENT', date: '2026-10-09', number: 'PAY-12', credit: '500.00', runningBalance: '1200.00', paymentId: 'pb', method: 'BANK', reference: 'ref 88' }),
        ]
      : [line({ id: 'u', kind: 'CHARGE', date: '2026-10-05', debit: '300.00', runningBalance: '300.00', receivableId: 'ru', origin: { type: 'ADJUSTMENT', title: null }, outstanding: '300.00' })];
  const ordered = r.url.searchParams.get('order') === 'asc' ? lines : [...lines].reverse();
  const totals = currency === 'ILS' ? { debit: '1700.00', credit: '500.00' } : { debit: '300.00', credit: '0.00' };
  return ok({ customerId: C1, currency, projectId: null, from, to, asOf: '2026-11-29', openingBalance: '0.00', totals, closingBalance: CLOSING[currency], lines: ordered, nextCursor: null });
};

function portal(path: string, routes: Record<string, Handler> = {}) {
  const api = stubApi({
    'GET /v1/me': () => ok(me([profile()])),
    ...emptyProfileRoutes(),
    'GET /v1/customers': () => ok(page(CUSTOMERS)),
    'GET /v1/projects': () => ok(page(PROJECTS)),
    [`GET /v1/customers/${C1}`]: () => ok(CUSTOMERS[0]),
    [`GET /v1/summaries/customers/${C1}`]: () => ok({ customerId: C1, lastPaymentOn: null, currencies: [{ currency: 'ILS' }, { currency: 'USD' }] }),
    'GET /v1/customer-balances': () =>
      ok({ asOf: '2026-11-29', balances: [{ customerId: C1, currency: 'ILS', balance: '1200.00' }, { customerId: C1, currency: 'USD', balance: '300.00' }] }),
    [STATEMENT]: statementHandler,
    ...routes,
  });
  return { ...renderPortal(path), api };
}

/** The bytes of what was saved, BOM kept (Blob.text() would strip it). */
function readBytes(blob: Blob): Promise<Uint8Array> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
}
/** MUT-665: signed in, the drawer opens on a PDF format; the CSV is the Spreadsheet format (ADR-355 point 9). */
async function spreadsheet(user: ReturnType<typeof portal>['user'], dialog: HTMLElement) {
  await user.click(dialog.querySelector<HTMLInputElement>('input[type="radio"][value="CSV"]')!);
}
const saved = () => vi.mocked(saveBlobAs).mock.calls[0]!;
const statementCalls = (calls: StubRequest[]) => calls.filter((c) => c.url.pathname === `/v1/customers/${C1}/statement`);

beforeEach(() => {
  localStorage.clear();
  localStorage.setItem(PORTAL_LANGUAGE_KEY, 'en');
  vi.mocked(saveBlobAs).mockClear();
});
afterEach(() => vi.unstubAllGlobals());

describe('the Statement button (MUT-9; one entry point with MUT-665, ADR-355 point 9)', () => {
  it('sits in the ledger card and opens the drawer through the URL, not a page', async () => {
    const { user, router } = portal(`/p/${ORG_A}/clients/${C1}`);
    await user.click(await screen.findByRole('button', { name: 'Statement' }));
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    expect(locationOf(router)).toContain('statement=true');
    expect(within(dialog).getByRole('button', { name: 'All movements' })).toHaveAttribute('aria-pressed', 'true');
    expect(within(dialog).getByText('ILS')).toBeInTheDocument();
    expect(within(dialog).getByText('USD')).toBeInTheDocument();
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(locationOf(router)).not.toContain('statement');
  });

  it('opens straight from the URL, keeping the period beside it', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?period=quarter&statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    expect(within(dialog).getByText(/\d{4} to .*\d{4}/)).toBeInTheDocument();
    // MUT-803: the card's Last 3 months opens as a range, not All
    expect(within(dialog).getByRole('button', { name: 'All movements' })).toHaveAttribute('aria-pressed', 'false');
    expect(within(dialog).getByRole('button', { name: 'Range' })).toHaveAttribute('aria-pressed', 'true');
  });
});

describe('downloading the statement (MUT-9)', () => {
  it('fetches every currency oldest first for the period, saves one CSV named after the client and the range, toasts, closes', async () => {
    const { user, api, router } = portal(`/p/${ORG_A}/clients/${C1}?period=quarter&statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    await screen.findByText('Statement downloaded.');
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(locationOf(router)).not.toContain('statement');

    const asks = statementCalls(api.calls).filter((c) => c.url.searchParams.get('order') === 'asc');
    expect(asks.map((c) => c.url.searchParams.get('currency'))).toEqual(['ILS', 'USD']);
    const from = asks[0]!.url.searchParams.get('from')!;
    const to = asks[0]!.url.searchParams.get('to')!;
    expect(from).toMatch(/^\d{4}-\d{2}-01$/);

    expect(saveBlobAs).toHaveBeenCalledTimes(1);
    const [blob, name] = saved();
    expect(name).toBe(`statement-Al-Quds-Bakery-${from}_${to}.csv`);
    expect((blob as Blob).type).toBe('text/csv;charset=utf-8');
    const bytes = await readBytes(blob as Blob);
    expect([...bytes.slice(0, 3)]).toEqual([0xef, 0xbb, 0xbf]);
    const csv = new TextDecoder('utf-8', { ignoreBOM: true }).decode(bytes);
    expect(csv).toContain('Statement,Al-Quds Bakery\r\n');
    expect(csv).toContain(`Period,${from},${to}\r\n`);
    expect(csv).toContain('Currency,ILS\r\n');
    expect(csv).toContain('Currency,USD\r\n');
    // the matter's name, the quoted Arabic title, the payment's method and reference, the server's totals
    expect(csv).toContain('2026-10-03,Accounts receivable,CHG-7,Lease dispute,"تعديل, ""خاص""",1700.00,,1700.00\r\n');
    expect(csv).toContain('2026-10-09,Cash receipts,PAY-12,,Bank transfer ref 88,,500.00,1200.00\r\n');
    expect(csv).toContain('Total,,,,,1700.00,500.00,1200.00\r\n');
    expect(csv).toContain('Total,,,,,300.00,0.00,300.00\r\n');
  });

  it('the file carries the same balance the ledger card shows for the period', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    expect(await screen.findByTestId('ledger-closing')).toHaveTextContent('1,200.00');
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    await screen.findByText('Statement downloaded.');
    const csv = new TextDecoder().decode(await readBytes(saved()[0] as Blob));
    expect(csv).toContain('Total,,,,,1700.00,500.00,1200.00');
    expect(saved()[1]).toMatch(/^statement-Al-Quds-Bakery-all_\d{4}-\d{2}-\d{2}\.csv$/);
  });

  it('in Arabic the headers, the file name and the toast are Arabic, the data stays ASCII', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'كشف حساب' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'تنزيل' }));
    await screen.findByText('تم تنزيل كشف الحساب.');
    const csv = new TextDecoder().decode(await readBytes(saved()[0] as Blob));
    expect(csv).toContain('كشف حساب,Al-Quds Bakery\r\n');
    expect(csv).toContain('التاريخ,النوع,الرقم,الملف,التفاصيل,المبلغ المفوتَر,المقبوضات,الرصيد\r\n');
    expect(csv).toContain('الرصيد الافتتاحي');
    expect(csv).toContain('2026-10-03,');
  });

  it('a failed statement keeps the drawer open with a banner and Download ready again; the retry saves the file', async () => {
    let failing = true;
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, {
      [STATEMENT]: (r) => (failing && r.url.searchParams.get('order') === 'asc' ? fail(500, 'INTERNAL') : statementHandler(r)),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent("Couldn't prepare the statement. Try again.");
    expect(saveBlobAs).not.toHaveBeenCalled();
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeEnabled();

    failing = false;
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    await screen.findByText('Statement downloaded.');
    expect(saveBlobAs).toHaveBeenCalledTimes(1);
  });

  it('too many movements for one file says so and asks for a shorter period', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    vi.mocked(fetchFullStatement).mockRejectedValueOnce(new StatementTooLargeError());
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Too many movements for one file. Choose a shorter period.');
    expect(saveBlobAs).not.toHaveBeenCalled();
  });

  it('closing the drawer mid-download cancels the request quietly: no file, no error', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`, {
      [STATEMENT]: (r) => (r.url.searchParams.get('order') === 'asc' ? never() : statementHandler(r)),
    });
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    await waitFor(() => expect(statementCalls(api.calls).some((c) => c.url.searchParams.get('order') === 'asc')).toBe(true));
    await user.click(within(dialog).getByRole('button', { name: 'Cancel' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    const signals = api.fetchMock.mock.calls.filter(([url]) => String(url).includes('order=asc')).map(([, init]) => (init as RequestInit).signal);
    expect(signals.length).toBeGreaterThan(0);
    expect(signals.every((s) => s?.aborted)).toBe(true);
    expect(saveBlobAs).not.toHaveBeenCalled();
    expect(screen.queryByRole('alert')).toBeNull();
  });
});

/** MUT-803 (Basel's pick C + B): the drawer's own period: a month, a run of months across years, exact From/To days. */
describe('the statement period control (MUT-803)', () => {
  beforeEach(() => {
    // Only the clock: timers and promises stay real for the portal.
    vi.useFakeTimers({ toFake: ['Date'] });
    vi.setSystemTime(new Date('2026-12-02T12:00:00'));
  });
  afterEach(() => vi.useRealTimers());

  const asked = (calls: StubRequest[]) => statementCalls(calls).find((c) => c.url.searchParams.get('order') === 'asc')!;

  it('one tap on a month asks for that month, first day to last, and fills From and To', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'October' }));
    expect(within(dialog).getByLabelText('From')).toHaveValue('2026-10-01');
    expect(within(dialog).getByLabelText('To')).toHaveValue('2026-10-31');
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    await screen.findByText('Statement downloaded.');
    expect(asked(api.calls).url.searchParams.get('from')).toBe('2026-10-01');
    expect(asked(api.calls).url.searchParams.get('to')).toBe('2026-10-31');
    expect(saved()[1]).toBe('statement-Al-Quds-Bakery-2026-10-01_2026-10-31.csv');
  });

  it('Range: two taps across years, the second earlier month first or last, both end days included', async () => {
    const { user, api } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'Range' }));
    await user.click(within(dialog).getByRole('button', { name: 'March' }));
    await user.click(within(dialog).getByRole('button', { name: 'Previous year' }));
    await user.click(within(dialog).getByRole('button', { name: 'October' }));
    expect(within(dialog).getByLabelText('From')).toHaveValue('2025-10-01');
    expect(within(dialog).getByLabelText('To')).toHaveValue('2026-03-31');
    await user.click(within(dialog).getByRole('button', { name: 'Download' }));
    await screen.findByText('Statement downloaded.');
    expect(asked(api.calls).url.searchParams.get('from')).toBe('2025-10-01');
    expect(saved()[1]).toBe('statement-Al-Quds-Bakery-2025-10-01_2026-03-31.csv');
  });

  it('editing From to a later day sets a day-precise range; From after To says so and Download stays off', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    await user.click(within(dialog).getByRole('button', { name: 'October' }));
    const from = within(dialog).getByLabelText('From');
    await user.clear(from);
    await user.type(from, '2026-10-15');
    expect(within(dialog).queryByRole('alert')).toBeNull();
    await user.clear(from);
    await user.type(from, '2026-11-05');
    expect(await within(dialog).findByRole('alert')).toHaveTextContent('Start is after end');
    expect(within(dialog).getByRole('button', { name: 'Download' })).toBeDisabled();
  });

  it('a future To is capped at today', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    const to = within(dialog).getByLabelText('To');
    await user.type(to, '2027-03-01');
    expect(to).toHaveValue('2026-12-02');
  });

  it('opens on the card’s period and leaves the card’s own select alone', async () => {
    const { user, router } = portal(`/p/${ORG_A}/clients/${C1}?period=month&statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    expect(within(dialog).getByLabelText('From')).toHaveValue('2026-12-01');
    expect(within(dialog).getByLabelText('To')).toHaveValue('2026-12-02');
    await user.click(within(dialog).getByRole('button', { name: 'All movements' }));
    expect(locationOf(router)).toContain('period=month');
  });

  it('months after the current one are not offered, and the year stepper stops at this year', async () => {
    vi.setSystemTime(new Date('2026-06-15T12:00:00'));
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    expect(within(dialog).getByRole('button', { name: 'June' })).toBeEnabled();
    expect(within(dialog).getByRole('button', { name: 'July' })).toBeDisabled();
    expect(within(dialog).getByRole('button', { name: 'Next year' })).toBeDisabled();
    await user.click(within(dialog).getByRole('button', { name: 'Previous year' }));
    expect(within(dialog).getByRole('button', { name: 'July' })).toBeEnabled();
  });

  it('arrow keys move through the month grid', async () => {
    const { user } = portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'Statement' });
    await spreadsheet(user, dialog);
    within(dialog).getByRole('button', { name: 'January' }).focus();
    await user.keyboard('{ArrowRight}');
    expect(within(dialog).getByRole('button', { name: 'February' })).toHaveFocus();
    await user.keyboard('{ArrowDown}');
    expect(within(dialog).getByRole('button', { name: 'May' })).toHaveFocus();
  });

  it('in Arabic the months are the Levantine names', async () => {
    localStorage.setItem(PORTAL_LANGUAGE_KEY, 'ar');
    portal(`/p/${ORG_A}/clients/${C1}?statement=true`);
    const dialog = await screen.findByRole('dialog', { name: 'كشف حساب' });
    for (const name of ['كانون الثاني', 'شباط', 'آذار', 'نيسان', 'أيار', 'حزيران', 'تموز', 'آب', 'أيلول', 'تشرين الأول', 'تشرين الثاني', 'كانون الأول']) {
      expect(within(dialog).getByRole('button', { name })).toBeInTheDocument();
    }
    expect(within(dialog).queryByText(/يناير|أكتوبر/)).toBeNull();
  });
});
